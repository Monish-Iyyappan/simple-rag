package com.example.rag;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

@Service
public class AuthService {

    private static final long TOKEN_VALID_MS = 24 * 60 * 60 * 1000L; // 24 hours
    private static final long INVITE_VALID_MS = 24 * 60 * 60 * 1000L; // 24 hours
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

    private MongoCollection<Document> invites() {
        return mongoClient.getDatabase("rag_db").getCollection("invites");
    }

    private void requireAdmin(String username) {
        Document caller = users().find(Filters.eq("username", username)).first();
        if (caller == null || !"admin".equals(caller.getString("role"))) {
            throw new ConnectionException("You don't have permission to do this.", 403);
        }
    }

    // Generates a 24-hour one-time invite code (admin only)
    public String createInvite(String callerUsername) {
        requireAdmin(callerUsername);
        byte[] bytes = new byte[9];
        random.nextBytes(bytes);
        String code = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);

        invites().insertOne(new Document("code", code)
                .append("createdBy", callerUsername)
                .append("used", false)
                .append("expiresAt", System.currentTimeMillis() + INVITE_VALID_MS));
        return code;
    }

    // Lists registered usernames (excluding caller) so owners can pick who to share with
    public List<String> listUsernames(String callerUsername) {
        List<String> names = new ArrayList<>();
        for (Document u : users().find(Filters.ne("username", callerUsername))
                .projection(new Document("username", 1).append("_id", 0))
                .sort(Sorts.ascending("username"))
                .limit(100)) {
            String name = u.getString("username");
            if (name != null) {
                names.add(name);
            }
        }
        return names;
    }

    // First-time setup uses env INVITE_CODE; after that, requires admin token OR one-time invite code
    public String register(String username, String password, String suppliedInviteCode, String authHeader) throws Exception {
        boolean hasAdmin = users().countDocuments(Filters.eq("role", "admin")) > 0;
        String cleanInvite = (suppliedInviteCode != null) ? suppliedInviteCode.trim() : "";
        boolean usingOneTimeInvite = false;
        String newRole;

        if (!hasAdmin) {
            // Setup mode (runs only once until an admin exists)
            if (cleanInvite.isEmpty() || !MessageDigest.isEqual(
                    inviteCode.getBytes(StandardCharsets.UTF_8),
                    cleanInvite.getBytes(StandardCharsets.UTF_8))) {
                throw new ConnectionException("You don't have permission to do this.", 403);
            }
            newRole = "admin";
        } else {
            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                // Logged-in admin creating an account directly
                requireAdmin(verifyAuthHeader(authHeader));
            } else if (!cleanInvite.isEmpty()) {
                // Self-signup using a valid, unused one-time invite code
                long now = System.currentTimeMillis();
                Document invite = invites().find(Filters.and(
                        Filters.eq("code", cleanInvite),
                        Filters.eq("used", false),
                        Filters.gt("expiresAt", now)
                )).first();
                if (invite == null) {
                    throw new ConnectionException("Invalid or expired invite code.", 403);
                }
                usingOneTimeInvite = true;
            } else {
                throw new ConnectionException("Invite code is required to sign up.", 403);
            }
            newRole = "user";
        }

        if (username == null || !username.matches("^[a-zA-Z0-9_-]{2,30}$")) {
            throw new IllegalArgumentException("Username must be 2-30 characters (letters, numbers, _ or -).");
        }
        if (password == null || password.length() < 8) {
            throw new IllegalArgumentException("Password must be at least 8 characters long.");
        }

        // Check if username already exists before consuming the invite code
        if (users().find(Filters.eq("username", username)).first() != null) {
            throw new IllegalArgumentException("Username is already taken.");
        }

        if (usingOneTimeInvite) {
            // Atomically mark the invite as used so two users cannot share one code
            Document consumed = invites().findOneAndUpdate(
                    Filters.and(
                            Filters.eq("code", cleanInvite),
                            Filters.eq("used", false),
                            Filters.gt("expiresAt", System.currentTimeMillis())
                    ),
                    Updates.set("used", true)
            );
            if (consumed == null) {
                throw new ConnectionException("Invalid or expired invite code.", 403);
            }
        }

        String passwordHash = hashPassword(password);
        users().insertOne(new Document("username", username)
                .append("passwordHash", passwordHash)
                .append("role", newRole)
                .append("createdAt", System.currentTimeMillis()));

        return newRole;
    }

    public record LoginResult(String token, String role) {}

    // Checks password and returns a signed login token and role
    public LoginResult login(String username, String password) throws Exception {
        if (username == null || password == null) {
            throw new ConnectionException("Invalid username or password.", 401);
        }

        Document user = users().find(Filters.eq("username", username.trim())).first();
        if (user == null || !verifyPassword(password, user.getString("passwordHash"))) {
            // Never reveal whether the username or password was wrong
            throw new ConnectionException("Invalid username or password.", 401);
        }

        String role = user.getString("role") != null ? user.getString("role") : "user";
        return new LoginResult(createToken(user.getString("username")), role);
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