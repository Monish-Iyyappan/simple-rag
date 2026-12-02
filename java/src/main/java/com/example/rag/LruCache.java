package com.example.rag;

import java.util.LinkedHashMap;
import java.util.Map;

public class LruCache<K,V> {

    private record Entry<V>(V value, long expiresAt) {}

    private final long ttlMS;
    private final Map<K,Entry<V>> map;

    public LruCache(int maxSize, long ttlMS){
        this.ttlMS = ttlMS;
        this.map = new LinkedHashMap<>(16, 0.75f, true){
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, Entry<V>> eldest){
                return size() > maxSize;
            }
        };
    }
    
    public synchronized V get(K key){
        Entry<V> entry = map.get(key);
        if (entry == null) return null;
        if (ttlMS > 0 && System.currentTimeMillis() > entry.expiresAt()){
            map.remove(key);
            return null;
        }
        return entry.value();
    }

    public synchronized void put(K key, V value) {
        long expiresAt = (ttlMS > 0) ? System.currentTimeMillis() + ttlMS : Long.MAX_VALUE;
        map.put(key, new Entry<>(value, expiresAt));
    }
    public synchronized void clear() {
        map.clear();
    }
}
