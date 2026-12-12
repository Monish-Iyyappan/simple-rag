package com.example.rag;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class HealthController {
    
    @GetMapping("/health")
    public String health(){
        return "RAG API is running";
    }

    @GetMapping("/capabilities")
    public Map<String, Boolean> capabilities(){
        return Map.of("supportsImages", true);
    }
}
