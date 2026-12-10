package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController 
public class AskController {
    private final RagService rag;

    public AskController(RagService rag){
        this.rag = rag;
    }

    // Routes request with per-request credentials
    @PostMapping("/ask")
    public RagService.AskResponse ask(@RequestBody RagService.AskRequest request, HttpServletRequest httpRequest) throws Exception{
        String userId = (String) httpRequest.getAttribute("userId");
        return rag.ask(request.question(), request.mode(), userId);
    }

    // Search using an uploaded picture (plus optional typed question and mode)
    @PostMapping("/ask-image")
    public RagService.AskResponse askWithImage(
            @RequestParam("image") MultipartFile image,
            @RequestParam(value = "question", required = false) String question,
            @RequestParam(value = "mode", defaultValue = "vector") String mode,
            HttpServletRequest httpRequest) throws Exception {
        if (image.isEmpty()) {
            throw new IllegalArgumentException("Image cannot be empty.");
        }
        if (image.getSize() > 2 * 1024 * 1024) {
            throw new IllegalArgumentException("Image exceeds 2MB limit.");
        }
        byte[] bytes = image.getBytes();
        String mimeType = IngestController.detectImageMime(bytes);
        if (mimeType == null) {
            throw new IllegalArgumentException("Invalid PNG or JPEG image.");
        }

        String userId = (String) httpRequest.getAttribute("userId");
        return rag.askWithImage(bytes, mimeType, question, mode, userId);
    }

    //handles bad question request
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<String> handleBadRequest(IllegalArgumentException e){
        return ResponseEntity.status(400).body(e.getMessage());
    }

    @ExceptionHandler(RateLimitException.class)
    public ResponseEntity<String> handleRateLimit(RateLimitException e){
        return ResponseEntity.status(429).body(e.getMessage());
    }

    // Handles connection and credential errors returning fixed error codes
    @ExceptionHandler(ConnectionException.class)
    public ResponseEntity<String> handleConnectionException(ConnectionException e){
        return ResponseEntity.status(e.getStatusCode()).body(e.getMessage());
    }

    // Fallback for general unhandled exceptions
    @ExceptionHandler(Exception.class)
    public ResponseEntity<String> handleError(Exception e){
        System.err.println("Unhandled server error: " + e.getMessage());
        return ResponseEntity.status(500)
                .body("Something went wrong on our side. Please try again.");
    }
}
