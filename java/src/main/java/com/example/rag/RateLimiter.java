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
    
    private static final int MAX_REQUEST = 10;

    private static final long WINDOW_MS = 60_000;

    private static final ConcurrentHashMap<String, Deque<Long>> userRequests = new ConcurrentHashMap<>();

    public static void checkLimit(String userId){
        long now = System.currentTimeMillis();

        userRequests.compute(userId, (key, timestamps) -> {
            if(timestamps == null){
                timestamps = new ArrayDeque<>();
            }

            while(!timestamps.isEmpty() && (now - timestamps.peekFirst() > WINDOW_MS)){
                timestamps.pollFirst();
            }

            if(timestamps.size() >= MAX_REQUEST){
                throw new RateLimitException("Too many requests. Please wait a minute and try again.");
            }

            timestamps.addLast(now);
            return timestamps;
        });
    }

}
