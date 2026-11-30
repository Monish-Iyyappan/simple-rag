package com.example.rag;

import com.example.rag.connection.RequestCredentials;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;

@RestController
public class IngestController {

    private final RagService rag;

    public IngestController(RagService rag) {
        this.rag = rag;
    }

    // Ingests file using per-request credentials
    @PostMapping("/ingest")
    public Map<String, Object> ingest(@RequestParam("file") MultipartFile file, HttpServletRequest request) throws Exception {
        RequestCredentials creds = RequestCredentials.from(request);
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
        int count = rag.ingest(file.getOriginalFilename(), text, creds.userId(), creds.mongoUri(), creds.apiKey());
        return Map.of("source", file.getOriginalFilename(), "chunksStored", count, "userId", creds.userId());
    }

    @DeleteMapping("/documents/{docId}")
    public Map<String, Object> deleteDocument(@PathVariable String docId, HttpServletRequest request){
        RequestCredentials creds = RequestCredentials.from(request);
        rag.deleteDocument(docId, creds.userId(), creds.mongoUri());
        return Map.of("deleted", docId, "userId", creds.userId());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<String> handleBadRequest(IllegalArgumentException e){
        return ResponseEntity.status(400).body(e.getMessage());
    }
    
}
