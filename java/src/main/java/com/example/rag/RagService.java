package com.example.rag;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.model.Filters;
import org.bson.Document;
import org.springframework.stereotype.Service;

import com.mongodb.client.model.Updates;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.mongodb.client.model.Sorts;
import java.util.Comparator;
import java.util.regex.Pattern;

@Service
public class RagService {
    
    // Request record with question and optional mode ("vector" or "hybrid")
    public record AskRequest(String question, String mode) {}
    public record SourceItem(String type, String text, String source, String mimeType, String imageData) {}
    public record AskResponse(String answer, List<SourceItem> sources) {}
    public record DocumentInfo(String source, boolean isOwner, List<String> sharedWith) {}

    private static final String MODEL = "gemini-3.5-flash-lite";
    private static final String URL = "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent";

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newHttpClient();
    private final HybridSearch hybridSearch = new HybridSearch();
    private final MongoClient mongoClient;
    private final String apiKey;

    private final LruCache<String, List<Double>> embeddingCache = new LruCache<>(500,0);
    private final LruCache<String, List<SourceItem>> retrievalCache = new LruCache<>(200, 5 * 60_000L);

    public RagService(MongoClient mongoClient, ServerConfig config) {
        this.mongoClient = mongoClient;
        this.apiKey = config.getGeminiApiKey();
    }

    public long deleteByDocument(MongoClient client, String docId, String userId) {
        return client.getDatabase("rag_db").getCollection("chunks")
            .deleteMany(Filters.and(Filters.eq("source", docId), Filters.or(
                        Filters.eq("ownerId", userId),
                        Filters.and(Filters.exists("ownerId", false), Filters.eq("userId", userId))
            ))).getDeletedCount();
    }
    
    public void deleteDocument(String docId, String userId){
        long deleted = deleteByDocument(mongoClient, docId, userId);
        if(deleted == 0){
            throw new ConnectionException("Document not found or you are not the owner.", 404);
        }
        retrievalCache.clear();
    }

    public void allowUser(String docId, String ownerId, String targetUser) {
        if (targetUser == null || targetUser.isBlank()) {
            throw new IllegalArgumentException("Username to allow cannot be empty.");
        }
        String cleanTarget = targetUser.trim();

        if (mongoClient.getDatabase("rag_db").getCollection("users")
                .find(Filters.eq("username", cleanTarget)).first() == null) {
            throw new IllegalArgumentException("User '" + cleanTarget + "' does not exist.");
        }

        var result = mongoClient.getDatabase("rag_db").getCollection("chunks")
                .updateMany(
                    Filters.and(Filters.eq("source", docId), Filters.eq("ownerId", ownerId)),
                    Updates.addToSet("userId", cleanTarget)
                );

        if (result.getMatchedCount() == 0) {
            throw new ConnectionException("Document not found or you are not the owner.", 404);
        }

        retrievalCache.clear();
    }

    // Removes another user's read access to an owned document (owner cannot remove self)
    public void revokeUser(String docId, String ownerId, String targetUser) {
        if (targetUser == null || targetUser.isBlank()) {
            throw new IllegalArgumentException("Username to remove cannot be empty.");
        }
        String cleanTarget = targetUser.trim();
        if (ownerId.equals(cleanTarget)) {
            throw new IllegalArgumentException("You cannot remove yourself as owner.");
        }

        var result = mongoClient.getDatabase("rag_db").getCollection("chunks")
                .updateMany(
                    Filters.and(Filters.eq("source", docId), Filters.eq("ownerId", ownerId)),
                    Updates.pull("userId", cleanTarget)
                );

        if (result.getMatchedCount() == 0) {
            throw new ConnectionException("Document not found or you are not the owner.", 404);
        }

        retrievalCache.clear();
    }

      // Lists unique documents the user owns or was allowed to view
  public List<DocumentInfo> listDocuments(String userId) {
      List<Document> pipeline = List.of(
          new Document("$match", new Document("userId", userId)),
          new Document("$group", new Document("_id", "$source")
              .append("ownerId", new Document("$first", "$ownerId"))
              .append("userId", new Document("$first", "$userId"))),
          new Document("$sort", new Document("_id", 1))
      );

      List<DocumentInfo> docs = new ArrayList<>();
      for (Document d : mongoClient.getDatabase("rag_db").getCollection("chunks").aggregate(pipeline)) {
          String source = d.getString("_id");
          if (source != null) {
              String ownerId = d.getString("ownerId");
              boolean isOwner = (ownerId == null) || userId.equals(ownerId);
              List<String> sharedWith = new ArrayList<>();
              if (isOwner) {
                  List<String> rawUsers = d.getList("userId", String.class);
                  if (rawUsers != null) {
                      for (String u : rawUsers) {
                          if (u != null && !u.equals(userId)) {
                              sharedWith.add(u);
                          }
                      }
                  }
              }
              docs.add(new DocumentInfo(source, isOwner, List.copyOf(sharedWith)));
          }
      }
      return docs;
  }

    // Vector search on autoembed_index filtered strictly by userId
    public List<Document> vectorSearch(MongoClient client, List<Double> queryVector, int limit, String userId) {
        List<Document> pipeline = List.of(
            new Document("$vectorSearch", new Document("index", "autoembed_index")
                .append("path", "embedding")
                .append("queryVector", queryVector)
                .append("numCandidates", 50)
                .append("limit", limit)
                .append("filter", new Document("userId", userId))),
            new Document("$project", new Document("text", 1)
                .append("source", 1)
                .append("chunkIndex", 1)
                .append("type", 1)
                .append("mimeType", 1)
                .append("imageData", 1))
        );

        List<Document> results = new ArrayList<>();
        for (Document d : client.getDatabase("rag_db").getCollection("chunks").aggregate(pipeline)) {
            results.add(d);
        }
        return results;
    }

    // Keyword search on Atlas Search text_index filtered strictly by userId
    public List<Document> keywordSearch(MongoClient client, String queryText, int limit, String userId) {
        List<Document> pipeline = List.of(
            new Document("$search", new Document("index", "text_index")
                .append("compound", new Document("must", List.of(
                    new Document("text", new Document("query", queryText).append("path", "text"))
                )).append("filter", List.of(
                    new Document("equals", new Document("path", "userId").append("value", userId))
                )))),
            new Document("$limit", limit),
            new Document("$project", new Document("text", 1)
                .append("source", 1)
                .append("chunkIndex", 1)
                .append("type", 1)
                .append("mimeType", 1)
                .append("imageData", 1))
        );

        List<Document> results = new ArrayList<>();
        for (Document d : client.getDatabase("rag_db").getCollection("chunks").aggregate(pipeline)) {
            results.add(d);
        }
        return results;
    }

    // Merges vector and keyword search results for a specific user
    public List<Document> hybridSearch(MongoClient client, List<Double> queryVector, String question, int k, String userId) {
        List<Document> vHits = vectorSearch(client, queryVector, 10, userId);
        List<Document> kHits = keywordSearch(client, question, 10, userId);
        return hybridSearch.merge(vHits, kHits, k);
    }

    private List<Double> getEmbedding(String text) throws Exception {
        String key = text.trim();
        List<Double> cached = embeddingCache.get(key);
        if(cached != null) return cached;
        List<Double> vector = new ArrayList<>();
        for(double v: App.embed(text, apiKey)){
            vector.add(v);
        }
        List<Double> immutable = List.copyOf(vector);
        embeddingCache.put(key, immutable);
        return immutable;
    }

    // Uses cached vectors first, then calls batch embedding only for missing chunks
    private List<List<Double>> getEmbeddingsBatch(List<String> texts) throws Exception {
        Map<String, List<Double>> vectors = new HashMap<>();
        List<String> missing = new ArrayList<>();
        Set<String> seenMissing = new HashSet<>();

        for (String text : texts) {
            String key = text.trim();
            List<Double> cached = embeddingCache.get(key);
            if (cached != null) {
                vectors.put(key, cached);
            } else if (seenMissing.add(key)) {
                missing.add(key);
            }
        }

        if (!missing.isEmpty()) {
            List<List<Double>> newVectors = App.embedBatch(missing, apiKey);
            for (int i = 0; i < missing.size(); i++) {
                String key = missing.get(i);
                List<Double> vec = newVectors.get(i);
                embeddingCache.put(key, vec);
                vectors.put(key, vec);
            }
        }

        List<List<Double>> result = new ArrayList<>(texts.size());
        for (String text : texts) {
            result.add(vectors.get(text.trim()));
        }
        return result;
    }

    // Lowercases and strips extra spaces and trailing punctuation so similar questions hit cache
    private String normalizeCacheQuestion(String question) {
        return question.trim().toLowerCase()
                .replaceAll("\\s+", " ")
                .replaceAll("[?.!,;:]+$", "")
                .trim();
    }

    // Shared helper to send a generateContent request to Gemini with 429/503 retries
    private String callGemini(String body) throws Exception {
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(URL))
                .timeout(Duration.ofSeconds(45))
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", apiKey)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        for (int attempt = 1; attempt <= 3 && (response.statusCode() == 503 || response.statusCode() == 429); attempt++) {
            Thread.sleep(attempt * 5000L);
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        }

        if (response.statusCode() == 400 || response.statusCode() == 401 || response.statusCode() == 403) {
            throw new ConnectionException("API_KEY_REJECTED", 400);
        }
        if (response.statusCode() != 200) {
            throw new RuntimeException("Gemini error " + response.statusCode() + ": " + response.body());
        }

        return mapper.readTree(response.body())
                .path("candidates").path(0).path("content").path("parts").path(0).path("text").asText();
    }

    // Sends an image to Gemini and returns a searchable text description
    public String describeImage(byte[] imageBytes, String mimeType, String prompt) throws Exception {
        String base64 = Base64.getEncoder().encodeToString(imageBytes);
        String body = mapper.writeValueAsString(Map.of(
            "contents", List.of(Map.of("parts", List.of(
                Map.of("text", prompt),
                Map.of("inlineData", Map.of("mimeType", mimeType, "data", base64))
            )))
        ));
        return callGemini(body).trim();
    }

    // Normal text search endpoint (existing /ask)
    public AskResponse ask(String question, String mode, String userId) throws Exception {
        PromptGuard.validateQuestion(question);
        return runRagSearch(question, question, mode, userId);
    }

    // Image search: Gemini describes the query image first, then runs normal vector or hybrid search
    public AskResponse askWithImage(byte[] imageBytes, String mimeType, String question, String mode, String userId) throws Exception {
        String cleanQuestion = (question != null) ? question.trim() : "";
        if (!cleanQuestion.isEmpty()) {
            PromptGuard.validateQuestion(cleanQuestion);
        }

        String imageDesc = describeImage(
                imageBytes,
                mimeType,
                "Describe what is shown in this picture concisely with key terms, labels, and objects for search."
        );
        String searchQuery = cleanQuestion.isEmpty() ? imageDesc : cleanQuestion + " " + imageDesc;
        String finalPromptQuestion = cleanQuestion.isEmpty()
                ? "Using the documents, explain what matches this picture: " + imageDesc
                : cleanQuestion;

        return runRagSearch(searchQuery, finalPromptQuestion, mode, userId);
    }

    private String findMentionedSource(String query, String userId) {
        if (query == null || query.isBlank()) return null;
        // Only inspect documents visible to this user (never expose other users' filenames)
        List<DocumentInfo> allowedDocs = new ArrayList<>(listDocuments(userId));
        allowedDocs.sort(Comparator.comparingInt((DocumentInfo d) -> d.source().length()).reversed());
        for (DocumentInfo doc : allowedDocs) {
            String name = doc.source();
            // Pattern.quote escapes dots/symbols safely and prevents regex injection
            String regex = "(?i)(?<![a-z0-9._-])" + Pattern.quote(name) + "(?![a-z0-9._-])";
            if (Pattern.compile(regex).matcher(query).find()) {
                return name;
            }
        }
        return null;
    }
    // Ranks chunks strictly inside one allowed document without needing an Atlas index change
    private List<Document> searchInDocument(String userId, String source, List<Double> queryVector, int limit) {
        List<Document> candidates = new ArrayList<>();
        for (Document d : mongoClient.getDatabase("rag_db").getCollection("chunks")
                .find(Filters.and(Filters.eq("userId", userId), Filters.eq("source", source)))
                .projection(new Document("text", 1)
                        .append("source", 1)
                        .append("chunkIndex", 1)
                        .append("type", 1)
                        .append("mimeType", 1)
                        .append("imageData", 1)
                        .append("embedding", 1))
                .sort(Sorts.ascending("chunkIndex"))
                .limit(200)) {
            candidates.add(d);
        }
        if (candidates.size() <= limit) {
            return candidates;
        }
        candidates.sort((a, b) -> Double.compare(
                cosineSimilarity(queryVector, b.get("embedding")),
                cosineSimilarity(queryVector, a.get("embedding"))
        ));
        return candidates.subList(0, limit);
    }
    private double cosineSimilarity(List<Double> queryVec, Object rawEmbedding) {
        if (!(rawEmbedding instanceof List<?> list) || list.size() != queryVec.size()) return -1.0;
        double dot = 0, normA = 0, normB = 0;
        for (int i = 0; i < queryVec.size(); i++) {
            if (!(list.get(i) instanceof Number num)) return -1.0;
            double a = queryVec.get(i);
            double b = num.doubleValue();
            dot += a * b;
            normA += a * a;
            normB += b * b;
        }
        double denom = Math.sqrt(normA) * Math.sqrt(normB);
        return denom == 0 ? 0.0 : dot / denom;
    }

    // Runs retrieval (with cache) + answer generation for both text and image search
    private AskResponse runRagSearch(String searchQuery, String finalQuestion, String mode, String userId) throws Exception {
        String searchMode = (mode != null && !mode.isBlank()) ? mode.toLowerCase() : "vector";
        String cacheKey = userId + "|" + searchMode + "|" + normalizeCacheQuestion(searchQuery);
        List<SourceItem> sources = retrievalCache.get(cacheKey);
        if(sources == null){
            List<Double> queryVector = getEmbedding(searchQuery);
            String mentionedSource = findMentionedSource(searchQuery, userId);
            List<Document> hits;
            if(mentionedSource != null){
                hits = searchInDocument(userId, mentionedSource, queryVector, 3);
            }
            else{
                hits = "hybrid".equals(searchMode) ? hybridSearch(mongoClient, queryVector, searchQuery, 3, userId) : vectorSearch(mongoClient, queryVector, 3, userId);
            }
            List<SourceItem> found = new ArrayList<>();
            for (Document d : hits) {
                String type = d.getString("type") != null ? d.getString("type") : "text";
                found.add(new SourceItem(
                        type,
                        d.getString("text"),
                        d.getString("source"),
                        d.getString("mimeType"),
                        d.getString("imageData")
                ));
            }
            sources = List.copyOf(found);
            if (!sources.isEmpty()) {
                retrievalCache.put(cacheKey, sources);
            }
        }

        StringBuilder context = new StringBuilder();
        for (SourceItem item : sources) {
           String label = PromptGuard.sanitizeContext(item.source() != null ? item.source() : "unknown");
           context.append("- [File:").append(label).append("] ").append(PromptGuard.sanitizeContext(item.text())).append("\n");
        }

        String userPrompt = PromptGuard.builderContent(context.toString(), finalQuestion);
        String body = mapper.writeValueAsString(Map.of(
            "system_instruction", Map.of("parts", List.of(Map.of("text", PromptGuard.getSystemInstruction()))),
            "contents", List.of(Map.of("parts", List.of(Map.of("text", userPrompt))))
        ));

        String answer = PromptGuard.sanitizeAnswer(callGemini(body));
        return new AskResponse(answer, sources);
    }

    // Stores text chunks plus any extracted/uploaded images (each described by Gemini first)
    public record ImagePayload(byte[] bytes, String mimeType) {}

    public int ingest(String source, String text, String userId) throws Exception {
        return ingestWithImages(source, text, List.of(), userId);
    }

    public int ingestWithImages(String source, String text, List<ImagePayload> images, String userId) throws Exception {
        var chunks = mongoClient.getDatabase("rag_db").getCollection("chunks");
        deleteByDocument(mongoClient, source, userId);

        List<String> allTexts = new ArrayList<>();
        List<Document> docs = new ArrayList<>();

        if (text != null && !text.isBlank()) {
            List<String> pieces = chunker.chunk(text, 600, 100);
            for (int i = 0; i < pieces.size(); i++) {
                allTexts.add(pieces.get(i));
                docs.add(new Document("text", pieces.get(i))
                        .append("type", "text")
                        .append("source", source)
                        .append("chunkIndex", docs.size())
                        .append("ownerId", userId)
                        .append("userId", List.of(userId)));
            }
        }

        for (ImagePayload img : images) {
            String desc = describeImage(
                    img.bytes(),
                    img.mimeType(),
                    "Describe this image in detail for document search. Include all visible text, labels, numbers, and concepts."
            );
            if (!desc.isBlank()) {
                String searchableText = "[Image from " + source + "] " + desc;
                allTexts.add(searchableText);
                docs.add(new Document("text", searchableText)
                        .append("type", "image")
                        .append("mimeType", img.mimeType())
                        .append("imageData", Base64.getEncoder().encodeToString(img.bytes()))
                        .append("source", source)
                        .append("chunkIndex", docs.size())
                        .append("ownerId", userId)
                        .append("userId", List.of(userId)));
            }
        }

        if (!docs.isEmpty()) {
            List<List<Double>> embeddings = getEmbeddingsBatch(allTexts);
            for (int i = 0; i < docs.size(); i++) {
                docs.get(i).append("embedding", embeddings.get(i));
            }
            chunks.insertMany(docs);
        }

        retrievalCache.clear();
        return docs.size();
    }
}
