package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import org.springframework.web.bind.annotation.RequestBody;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;

@RestController
public class IngestController {

    private final RagService rag;
    private final AuthService auth;

    public record AllowRequest(String username) {}

    public IngestController(RagService rag, AuthService auth) {
        this.rag = rag;
        this.auth = auth;
    }

    // Ingests file using per-request credentials
    @PostMapping("/ingest")
    public Map<String, Object> ingest(@RequestParam("file") MultipartFile file, HttpServletRequest request) throws Exception {
        String userId = auth.verifyAuthHeader(request.getHeader("Authorization"));
        RateLimiter.checkLimit(userId);
        if(file.isEmpty()){
            throw new IllegalArgumentException("File cannot be empty.");
        }
        if(file.getSize() > 2*1024*1024){
            throw new IllegalArgumentException("File exceeds 2MB limit.");
        }
        String name = file.getOriginalFilename();
        if(name == null || (!name.endsWith(".txt") && !name.endsWith(".md"))){
            throw new IllegalArgumentException("Only .txt and .md files are allowed.");
        }
        String text = new String(file.getBytes(), StandardCharsets.UTF_8);
        int count = rag.ingest(file.getOriginalFilename(), text, userId);
        return Map.of("source", file.getOriginalFilename(), "chunksStored", count, "userId", userId);
    }

    @DeleteMapping("/documents/{docId}")
    public Map<String, Object> deleteDocument(@PathVariable String docId, HttpServletRequest request) throws Exception{
        String userId = auth.verifyAuthHeader(request.getHeader("Authorization"));
        rag.deleteDocument(docId, userId);
        return Map.of("deleted", docId, "userId", userId);
    }

    @PostMapping("/documents/{docId}/allow")
    public Map<String, Object> allowUser(@PathVariable String docId, @RequestBody AllowRequest body, HttpServletRequest request) throws Exception {
        String ownerId = auth.verifyAuthHeader(request.getHeader("Authorization"));
        rag.allowUser(docId, ownerId, body.username());
        return Map.of("document", docId, "allowedUser", body.username(), "owner", ownerId);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<String> handleBadRequest(IllegalArgumentException e){
        return ResponseEntity.status(400).body(e.getMessage());
    }

    @ExceptionHandler(RateLimitException.class)
    public ResponseEntity<String> handleRateLimit(RateLimitException e) {
        return ResponseEntity.status(429).body(e.getMessage());
    }

    @ExceptionHandler(ConnectionException.class)
    public ResponseEntity<String> handleAuthError(ConnectionException e) {
        return ResponseEntity.status(e.getStatusCode()).body(e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<String> handleError(Exception e) {
        System.err.println("Ingest error: " + e.getMessage());
        return ResponseEntity.status(500).body("Something went wrong on our side. Please try again.");
    } 
}
