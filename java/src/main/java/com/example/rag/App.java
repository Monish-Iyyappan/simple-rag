package com.example.rag;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class App {
    private static final String MODEL = "gemini-embedding-001";
    private static final String URL =
            "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":embedContent";
    private static final String BATCH_URL =
            "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":batchEmbedContents";
    // Safe default for free-tier keys; raise up to 100 on higher API tiers
    private static final int BATCH_SIZE = 25;

    private static final ObjectMapper mapper = new ObjectMapper();
    // Single shared HttpClient reuses TCP/TLS connections across all embedding calls
    private static final HttpClient client = HttpClient.newHttpClient();

    static double[] embed(String text, String key) throws Exception {
        String body = mapper.writeValueAsString(Map.of(
                "content", Map.of("parts", List.of(Map.of("text", text))),
                "outputDimensionality", 768
        ));

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(URL))
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", key)
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        if(response.statusCode() == 400 || response.statusCode() == 401 || response.statusCode() == 403){
            System.err.println("Error: API_KEY_REJECTED");
            throw new ConnectionException("API_KEY_REJECTED", 400);
        }
        if (response.statusCode() != 200) {
            throw new RuntimeException("Gemini embed failed with HTTP " + response.statusCode());
        }

        JsonNode values = mapper.readTree(response.body()).path("embedding").path("values");
        double[] vector = new double[values.size()];
        for (int i = 0; i < vector.length; i++) {
            vector[i] = values.get(i).asDouble();
        }
        return vector;
    }

    // Embeds many chunks in batches of BATCH_SIZE using one HTTP request per batch
    static List<List<Double>> embedBatch(List<String> texts, String key) throws Exception {
        List<List<Double>> allVectors = new ArrayList<>();

        for (int start = 0; start < texts.size(); start += BATCH_SIZE) {
            int end = Math.min(start + BATCH_SIZE, texts.size());
            List<String> batch = texts.subList(start, end);

            List<Map<String, Object>> requests = new ArrayList<>();
            for (String text : batch) {
                requests.add(Map.of(
                        "model", "models/" + MODEL,
                        "content", Map.of("parts", List.of(Map.of("text", text))),
                        "outputDimensionality", 768
                ));
            }
            String body = mapper.writeValueAsString(Map.of("requests", requests));

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(BATCH_URL))
                    .timeout(Duration.ofSeconds(60))
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", key)
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();

            // Retry twice (30s each = 60s total) so a 1-minute free-tier limit can reset
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            for (int attempt = 1; attempt <= 2 && (response.statusCode() == 429 || response.statusCode() == 503); attempt++) {
                Thread.sleep(30_000L);
                response = client.send(request, HttpResponse.BodyHandlers.ofString());
            }

            if (response.statusCode() == 400 || response.statusCode() == 401 || response.statusCode() == 403) {
                System.err.println("Error: API_KEY_REJECTED");
                throw new ConnectionException("API_KEY_REJECTED", 400);
            }
            if (response.statusCode() != 200) {
                throw new RuntimeException("Gemini batch embed failed with HTTP " + response.statusCode());
            }

            JsonNode embeddings = mapper.readTree(response.body()).path("embeddings");
            if (!embeddings.isArray() || embeddings.size() != batch.size()) {
                throw new RuntimeException("Gemini batch embed returned an unexpected count.");
            }

            for (JsonNode item : embeddings) {
                JsonNode values = item.path("values");
                List<Double> vector = new ArrayList<>(values.size());
                for (int i = 0; i < values.size(); i++) {
                    vector.add(values.get(i).asDouble());
                }
                allVectors.add(List.copyOf(vector));
            }

            // Brief pause between batches to avoid spiking tokens per minute
            if (end < texts.size()) {
                Thread.sleep(2000L);
            }
        }

        return allVectors;
    }

    static double cosine(double[] a, double[] b) {
        double dot = 0, normA = 0, normB = 0;
        for (int i = 0; i < a.length; i++) {
            dot += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }
        return dot / (Math.sqrt(normA) * Math.sqrt(normB));
    }

    public static void main(String[] args) throws Exception {
        String key = System.getenv("GEMINI_API_KEY");
        if (key == null || key.isBlank()) {
            System.out.println("Key not found. Check the variable name and restart VS Code.");
            return;
        }

        double[] java = embed("Java is a programming language.", key);
        double[] python = embed("Python is used to write software.", key);
        double[] mango = embed("I love eating mango ice cream.", key);

        System.out.println("Java vs Python: " + cosine(java, python));
        System.out.println("Java vs Mango: " + cosine(java, mango));
    }
}