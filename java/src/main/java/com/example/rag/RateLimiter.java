package com.example.rag;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

class RateLimitException extends RuntimeException{
    public RateLimitException(String message){
        super(message);
    }
}

public class RateLimiter {
    
    // Keep login/signup brute-force limit tight (10/min), allow 60/min for logged-in actions
    private static final int MAX_AUTH_REQUESTS = 10;
    private static final int MAX_USER_REQUESTS = 60;

    private static final long WINDOW_MS = 60_000;

    private static final ConcurrentHashMap<String, Deque<Long>> userRequests = new ConcurrentHashMap<>();

    public static void checkLimit(String keyId){
        long now = System.currentTimeMillis();
        int limit = keyId.startsWith("auth:") ? MAX_AUTH_REQUESTS : MAX_USER_REQUESTS;

        userRequests.compute(keyId, (key, timestamps) -> {
            if(timestamps == null){
                timestamps = new ArrayDeque<>();
            }

            while(!timestamps.isEmpty() && (now - timestamps.peekFirst() > WINDOW_MS)){
                timestamps.pollFirst();
            }

            if(timestamps.size() >= limit){
                throw new RateLimitException("Too many requests. Please wait a minute and try again.");
            }

            timestamps.addLast(now);
            return timestamps;
        });
    }

}
