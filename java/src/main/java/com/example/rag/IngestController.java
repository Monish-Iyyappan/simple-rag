package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;

import org.springframework.web.bind.annotation.RequestBody;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;

import java.nio.file.Paths;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;

@RestController
public class IngestController {

    private final RagService rag;

    public record AllowRequest(String username) {}

    public IngestController(RagService rag) {
        this.rag = rag;
    }

    // Ingests file using per-request credentials
    @PostMapping("/ingest")
    public Map<String, Object> ingest(@RequestParam("file") MultipartFile file, HttpServletRequest request) throws Exception {
        String userId = (String) request.getAttribute("userId");
        if(file.isEmpty()){
            throw new IllegalArgumentException("File cannot be empty.");
        }
        if(file.getSize() > 5*1024*1024){
            throw new IllegalArgumentException("File exceeds 5MB limit.");
        }
        String name = file.getOriginalFilename();
        String safeName = (name != null) ? Paths.get(name).getFileName().toString() : "";
        String lower = safeName.toLowerCase();

        if (!lower.endsWith(".txt") && !lower.endsWith(".md") && !lower.endsWith(".pdf")) {
            throw new IllegalArgumentException("Only .txt, .md, and .pdf files are allowed.");
        }

        byte[] bytes = file.getBytes();
        String text;
        if (lower.endsWith(".pdf")) {
            // Verify real PDF magic header (%PDF-)
            if (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' || bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-') {
                throw new IllegalArgumentException("Invalid PDF file.");
            }
            try (PDDocument doc = Loader.loadPDF(bytes)) {
                text = new PDFTextStripper().getText(doc);
            } catch (Exception e) {
                throw new IllegalArgumentException("Could not read PDF file.");
            }
        } else {
            text = new String(bytes, StandardCharsets.UTF_8);
        }

        if (text == null || text.isBlank()) {
            throw new IllegalArgumentException("No readable text found in this file.");
        }
        if (text.length() > 100_000) {
            throw new IllegalArgumentException("Document text is too large (max 100,000 characters).");
        }

        int count = rag.ingest(safeName, text, userId);
        return Map.of("source", safeName, "chunksStored", count, "userId", userId);
    }

      // Lists all documents visible to the logged-in user
    @GetMapping("/documents")
    public List<RagService.DocumentInfo> listDocuments(HttpServletRequest request) {
        String userId = (String) request.getAttribute("userId");
        return rag.listDocuments(userId);
    }

    @DeleteMapping("/documents/{docId}")
    public Map<String, Object> deleteDocument(@PathVariable String docId, HttpServletRequest request) throws Exception{
        String userId = (String) request.getAttribute("userId");
        rag.deleteDocument(docId, userId);
        return Map.of("deleted", docId, "userId", userId);
    }

    @PostMapping("/documents/{docId}/allow")
    public Map<String, Object> allowUser(@PathVariable String docId, @RequestBody AllowRequest body, HttpServletRequest request) throws Exception {
        String ownerId = (String) request.getAttribute("userId");
        rag.allowUser(docId, ownerId, body.username());
        return Map.of("document", docId, "allowedUser", body.username(), "owner", ownerId);
    }

    // Removes another user's read access to an owned document
    @DeleteMapping("/documents/{docId}/allow/{username}")
    public Map<String, Object> revokeUser(@PathVariable String docId, @PathVariable String username, HttpServletRequest request) {
        String ownerId = (String) request.getAttribute("userId");
        rag.revokeUser(docId, ownerId, username);
        return Map.of("document", docId, "removedUser", username, "owner", ownerId);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<String> handleFileTooLarge(MaxUploadSizeExceededException e) {
        return ResponseEntity.status(400).body("File exceeds 5MB limit.");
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
