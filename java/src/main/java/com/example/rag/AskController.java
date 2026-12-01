package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController 
public class AskController {
    private final RagService rag;
    private final AuthService auth;

    public AskController(RagService rag, AuthService auth){
        this.rag = rag;
        this.auth = auth;
    }

    // Routes request with per-request credentials
    @PostMapping("/ask")
    public RagService.AskResponse ask(@RequestBody RagService.AskRequest request, HttpServletRequest httpRequest) throws Exception{
        String userId = auth.verifyAuthHeader(httpRequest.getHeader("Authorization"));
        RateLimiter.checkLimit(userId);
        return rag.ask(request.question(), request.mode(), userId);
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
