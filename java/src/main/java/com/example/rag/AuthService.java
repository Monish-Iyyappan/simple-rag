package com.example.rag;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import org.bson.Document;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

@Service
public class AuthService {

    private static final long TOKEN_VALID_MS = 24 * 60 * 60 * 1000L; // 24 hours
    private static final int PBKDF2_ITERATIONS = 65_536;
    private static final int KEY_LENGTH_BITS = 256;

    private final MongoClient mongoClient;
    private final String authSecret;
    private final SecureRandom random = new SecureRandom();

    private final String inviteCode;

    public AuthService(MongoClient mongoClient, ServerConfig config) {
        this.mongoClient = mongoClient;
        this.authSecret = config.getAuthSecret();
        this.inviteCode = config.getInviteCode();
    }

    private MongoCollection<Document> users() {
        return mongoClient.getDatabase("rag_db").getCollection("users");
    }

    // Creates a new user account in MongoDB
     // First-time setup creates 1 admin using INVITE_CODE; after that, only an admin can register users
 public String register(String username, String password, String suppliedInviteCode, String authHeader) throws Exception {
     boolean hasAdmin = users().countDocuments(Filters.eq("role", "admin")) > 0;
     String newRole;

     if (!hasAdmin) {
         // Setup mode (runs only once until an admin exists)
         if (suppliedInviteCode == null || !MessageDigest.isEqual(
                 inviteCode.getBytes(StandardCharsets.UTF_8),
                 suppliedInviteCode.trim().getBytes(StandardCharsets.UTF_8))) {
             throw new ConnectionException("You don't have permission to do this.", 403);
         }
         newRole = "admin";
     } else {
         // Normal mode: only a logged-in admin can create new employee accounts
         String callerUsername = verifyAuthHeader(authHeader);
         Document caller = users().find(Filters.eq("username", callerUsername)).first();
         if (caller == null || !"admin".equals(caller.getString("role"))) {
             throw new ConnectionException("You don't have permission to do this.", 403);
         }
         newRole = "user";
     }

     if (username == null || !username.matches("^[a-zA-Z0-9_-]{2,30}$")) {
         throw new IllegalArgumentException("Username must be 2-30 characters (letters, numbers, _ or -).");
     }
     if (password == null || password.length() < 8) {
         throw new IllegalArgumentException("Password must be at least 8 characters long.");
     }

     // Check if username already exists
     if (users().find(Filters.eq("username", username)).first() != null) {
         throw new IllegalArgumentException("Username is already taken.");
     }

     String passwordHash = hashPassword(password);
     users().insertOne(new Document("username", username)
             .append("passwordHash", passwordHash)
             .append("role", newRole)
             .append("createdAt", System.currentTimeMillis()));

     return newRole;
 }

    // Checks password and returns a signed login token
    public String login(String username, String password) throws Exception {
        if (username == null || password == null) {
            throw new ConnectionException("Invalid username or password.", 401);
        }

        Document user = users().find(Filters.eq("username", username.trim())).first();
        if (user == null || !verifyPassword(password, user.getString("passwordHash"))) {
            // Never reveal whether the username or password was wrong
            throw new ConnectionException("Invalid username or password.", 401);
        }

        return createToken(user.getString("username"));
    }

    // Verifies the "Authorization: Bearer <token>" header and returns the username
    public String verifyAuthHeader(String authHeader) throws Exception {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw new ConnectionException("Your session has expired. Please log in again.", 401);
        }

        String token = authHeader.substring(7).trim();
        String[] parts = token.split("\\.");
        if (parts.length != 2) {
            throw new ConnectionException("Your session has expired. Please log in again.", 401);
        }

        // Check HMAC signature using constant-time comparison
        String expectedSig = sign(parts[0]);
        if (!MessageDigest.isEqual(
                expectedSig.getBytes(StandardCharsets.UTF_8),
                parts[1].getBytes(StandardCharsets.UTF_8))) {
            throw new ConnectionException("Your session has expired. Please log in again.", 401);
        }

        // Decode payload and check expiration
        String payload = new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8);
        String[] fields = payload.split("\\|");
        if (fields.length != 2) {
            throw new ConnectionException("Your session has expired. Please log in again.", 401);
        }

        long expiresAt = Long.parseLong(fields[1]);
        if (System.currentTimeMillis() > expiresAt) {
            throw new ConnectionException("Your session has expired. Please log in again.", 401);
        }

        return fields[0];
    }

    private String hashPassword(String password) throws Exception {
        byte[] salt = new byte[16];
        random.nextBytes(salt);
        byte[] hash = pbkdf2(password, salt);
        return Base64.getEncoder().encodeToString(salt) + ":" + Base64.getEncoder().encodeToString(hash);
    }

    private boolean verifyPassword(String password, String stored) throws Exception {
        if (stored == null || !stored.contains(":")) return false;
        String[] parts = stored.split(":");
        byte[] salt = Base64.getDecoder().decode(parts[0]);
        byte[] expectedHash = Base64.getDecoder().decode(parts[1]);
        byte[] actualHash = pbkdf2(password, salt);
        return MessageDigest.isEqual(expectedHash, actualHash);
    }

    private byte[] pbkdf2(String password, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, PBKDF2_ITERATIONS, KEY_LENGTH_BITS);
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
    }

    private String createToken(String username) throws Exception {
        long expiresAt = System.currentTimeMillis() + TOKEN_VALID_MS;
        String raw = username + "|" + expiresAt;
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(raw.getBytes(StandardCharsets.UTF_8));
        return payload + "." + sign(payload);
    }

    private String sign(String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(authSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] sig = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(sig);
    }
}