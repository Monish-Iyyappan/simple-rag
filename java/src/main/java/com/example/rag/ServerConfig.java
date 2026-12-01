package com.example.rag;

import com.mongodb.client.MongoClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class ServerConfig {
    
    private final String mongoUri;
    private final String geminiApiKey;
    private final String authSecret;
    private final String inviteCode;

    public ServerConfig(){
        this.mongoUri = requireEnv("MONGODB_URI");
        this.geminiApiKey = requireEnv("GEMINI_API_KEY");
        this.authSecret = requireEnv("AUTH_SECRET");
        this.inviteCode = requireEnv("INVITE_CODE");

        if(this.authSecret.length() < 16){
            throw new IllegalArgumentException("AUTH_SECRET must be at least 16 characters long.");
        }
    }

    private String requireEnv(String name){
        String value = System.getenv(name);
        if(value == null || value.isBlank()){
            throw new IllegalArgumentException("Missing required environment variable: " + name);
        }
        return value.trim();
    }

    @Bean(destroyMethod = "close")
    public MongoClient mongoClient() {
        return MongoConnection.createAndPing(mongoUri);
    }

    public String getGeminiApiKey() {
        return geminiApiKey;
    }

    public String getAuthSecret() {
        return authSecret;
    }

    public String getInviteCode(){
        return inviteCode;
    }
}
