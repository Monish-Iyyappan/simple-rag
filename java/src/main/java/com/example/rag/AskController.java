package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.List;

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

    // Search using 1 to 3 uploaded pictures (plus optional typed question and mode)
    @PostMapping("/ask-image")
    public RagService.AskResponse askWithImage(
            @RequestParam("images") List<MultipartFile> images,
            @RequestParam(value = "question", required = false) String question,
            @RequestParam(value = "mode", defaultValue = "vector") String mode,
            HttpServletRequest httpRequest) throws Exception {
        if (images == null || images.isEmpty()) {
            throw new IllegalArgumentException("At least one image is required.");
        }
        if (images.size() > 3) {
            throw new IllegalArgumentException("You can search with up to 3 images at once.");
        }

        List<RagService.ImagePayload> cleanImages = new ArrayList<>();
        for (MultipartFile image : images) {
            if (image.isEmpty()) {
                throw new IllegalArgumentException("Image cannot be empty.");
            }
            if (image.getSize() > 2 * 1024 * 1024) {
                throw new IllegalArgumentException("Each image must be 2MB or smaller.");
            }
            byte[] bytes = image.getBytes();
            String mimeType = IngestController.detectImageMime(bytes);
            if (mimeType == null) {
                throw new IllegalArgumentException("Invalid PNG or JPEG image.");
            }
            byte[] cleanBytes = IngestController.stripImageMetadata(bytes, mimeType);
            cleanImages.add(new RagService.ImagePayload(cleanBytes, mimeType));
        }

        String userId = (String) httpRequest.getAttribute("userId");
        return rag.askWithImages(cleanImages, question, mode, userId);
    }

    //handles bad question request
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<String> handleFileTooLarge(MaxUploadSizeExceededException e) {
        return ResponseEntity.status(400).body("File exceeds 5MB limit.");
    }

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
