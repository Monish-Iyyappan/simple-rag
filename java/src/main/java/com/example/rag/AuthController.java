package com.example.rag;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;

@RestController
public class AuthController{

    public record AuthRequest(String username, String password, String inviteCode){}
    private final AuthService authService;

    public AuthController(AuthService authService){
        this.authService = authService;
    }

    @PostMapping("/register")
    public Map<String, String> register(@RequestBody AuthRequest request, HttpServletRequest httpRequest) throws Exception {
        RateLimiter.checkLimit("auth:" + httpRequest.getRemoteAddr());
        String role = authService.register(
        request.username(),
        request.password(),
        request.inviteCode(),
        httpRequest.getHeader("Authorization"));
        return Map.of("message", "Created " + role + " account for " + request.username());
    }

    @PostMapping("/login")
    public Map<String, String> login(@RequestBody AuthRequest request, HttpServletRequest httpRequest) throws Exception{
        RateLimiter.checkLimit("auth:" + httpRequest.getRemoteAddr());
        String token = authService.login(request.username(), request.password());
        return Map.of("token", token, "username", request.username());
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
    public ResponseEntity<String> handleAuthError(ConnectionException e){
        return ResponseEntity.status(e.getStatusCode()).body(e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<String> handleError(Exception e){
        System.err.println("Auth error: " + e.getMessage());
        return ResponseEntity.status(500).body("Something went wrong on our side. Please try again.");
    }
}
