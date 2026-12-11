package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;

import org.springframework.web.bind.annotation.RequestBody;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;

import java.nio.file.Paths;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Iterator;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;

@RestController
public class IngestController {

    private final RagService rag;

    public record AllowRequest(String username) {}

    public IngestController(RagService rag) {
        this.rag = rag;
    }

    // Ingests file using per-request credentials
    @PostMapping("/ingest")
    public Map<String, Object> ingest(@RequestParam("file") MultipartFile file, HttpServletRequest request) throws Exception {
        String userId = (String) request.getAttribute("userId");
        if(file.isEmpty()){
            throw new IllegalArgumentException("File cannot be empty.");
        }
        if(file.getSize() > 5*1024*1024){
            throw new IllegalArgumentException("File exceeds 5MB limit.");
        }
        String name = file.getOriginalFilename();
        String safeName = (name != null) ? Paths.get(name).getFileName().toString().trim() : "";
        if (safeName.isBlank() || safeName.length() > 120 || safeName.contains("..")) {
            throw new IllegalArgumentException("Invalid filename.");
        }
        String lower = safeName.toLowerCase();

        boolean isImage = lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg");
        if (!lower.endsWith(".txt") && !lower.endsWith(".md") && !lower.endsWith(".pdf") && !isImage) {
            throw new IllegalArgumentException("Only .txt, .md, .pdf, .png, .jpg, and .jpeg files are allowed.");
        }

        byte[] bytes = file.getBytes();
        String text = "";
        List<RagService.ImagePayload> images = new ArrayList<>();

        if (isImage) {
            if (bytes.length > 2 * 1024 * 1024) {
                throw new IllegalArgumentException("Image exceeds 2MB limit.");
            }
            String mimeType = detectImageMime(bytes);
            if (mimeType == null) {
                throw new IllegalArgumentException("Invalid PNG or JPEG image.");
            }
            images.add(new RagService.ImagePayload(stripImageMetadata(bytes, mimeType), mimeType));
        } else if (lower.endsWith(".pdf")) {
            // Verify real PDF magic header (%PDF-)
            if (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' || bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-') {
                throw new IllegalArgumentException("Invalid PDF file.");
            }
            try (PDDocument doc = Loader.loadPDF(bytes)) {
                text = new PDFTextStripper().getText(doc);
                images.addAll(extractPdfImages(doc, 5));
            } catch (Exception e) {
                throw new IllegalArgumentException("Could not read PDF file.");
            }
        } else {
            text = new String(bytes, StandardCharsets.UTF_8);
        }

        if ((text == null || text.isBlank()) && images.isEmpty()) {
            throw new IllegalArgumentException("No readable text or images found in this file.");
        }
        if (text != null && text.length() > 100_000) {
            throw new IllegalArgumentException("Document text is too large (max 100,000 characters).");
        }
        if (!images.isEmpty()) {
            RateLimiter.checkLimit("image:" + userId);
        }

        int count = rag.ingestWithImages(safeName, text, images, userId);
        return Map.of("source", safeName, "chunksStored", count, "userId", userId);
    }

    // Checks PNG (89 50 4E 47) or JPEG (FF D8 FF) magic bytes
    static String detectImageMime(byte[] bytes) {
        if (bytes.length >= 4 && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G') {
            return "image/png";
        }
        if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        return null;
    }

    // Validates dimensions before decoding (stops decompression bombs) and re-encodes to strip EXIF metadata
    static byte[] stripImageMetadata(byte[] bytes, String mimeType) {
        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) {
                throw new IllegalArgumentException("Invalid or corrupted image file.");
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(iis, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > 4096 || height > 4096 || (long) width * height > 16_000_000L) {
                    throw new IllegalArgumentException("Image dimensions are too large (max 4096x4096).");
                }
            } finally {
                reader.dispose();
            }

            BufferedImage img = ImageIO.read(new ByteArrayInputStream(bytes));
            if (img == null) {
                throw new IllegalArgumentException("Invalid or corrupted image file.");
            }
            String format = "image/png".equals(mimeType) ? "png" : "jpg";
            BufferedImage outputImg = img;
            if ("jpg".equals(format) && img.getColorModel().hasAlpha()) {
                outputImg = new BufferedImage(img.getWidth(), img.getHeight(), BufferedImage.TYPE_INT_RGB);
                Graphics2D g = outputImg.createGraphics();
                g.drawImage(img, 0, 0, Color.WHITE, null);
                g.dispose();
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!ImageIO.write(outputImg, format, out)) {
                throw new IllegalArgumentException("Could not process image file.");
            }
            byte[] clean = out.toByteArray();
            if (clean.length > 2 * 1024 * 1024) {
                throw new IllegalArgumentException("Processed image exceeds 2MB limit.");
            }
            return clean;
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException("Invalid or corrupted image file.");
        }
    }

    // Extracts up to maxImages meaningful images (100x100..4096x4096) from a PDF
    private List<RagService.ImagePayload> extractPdfImages(PDDocument doc, int maxImages) throws Exception {
        List<RagService.ImagePayload> list = new ArrayList<>();
        for (PDPage page : doc.getPages()) {
            PDResources resources = page.getResources();
            if (resources == null) continue;
            for (COSName name : resources.getXObjectNames()) {
                if (list.size() >= maxImages) return list;
                if (resources.getXObject(name) instanceof PDImageXObject imgObj) {
                    int w = imgObj.getWidth();
                    int h = imgObj.getHeight();
                    if (w < 100 || h < 100 || w > 4096 || h > 4096) continue;
                    BufferedImage bImg = imgObj.getImage();
                    if (bImg == null) continue;
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    ImageIO.write(bImg, "png", out);
                    if (out.size() <= 2 * 1024 * 1024) {
                        list.add(new RagService.ImagePayload(out.toByteArray(), "image/png"));
                    }
                }
            }
        }
        return list;
    }

    // Lists all documents visible to the logged-in user
    @GetMapping("/documents")
    public List<RagService.DocumentInfo> listDocuments(HttpServletRequest request) {
        String userId = (String) request.getAttribute("userId");
        return rag.listDocuments(userId);
    }

    // Protected endpoint to fetch an image by imageId only for authorized users
    @GetMapping("/images/{imageId}")
    public ResponseEntity<byte[]> getImage(@PathVariable String imageId, HttpServletRequest request) {
        String userId = (String) request.getAttribute("userId");
        RagService.ImagePayload img = rag.getAuthorizedImage(imageId, userId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(img.mimeType()))
                .header("X-Content-Type-Options", "nosniff")
                .header("Cache-Control", "private, no-store")
                .body(img.bytes());
    }

    @DeleteMapping("/documents/{docId}")
    public Map<String, Object> deleteDocument(@PathVariable String docId, HttpServletRequest request) throws Exception{
        String userId = (String) request.getAttribute("userId");
        rag.deleteDocument(docId, userId);
        return Map.of("deleted", docId, "userId", userId);
    }

    @PostMapping("/documents/{docId}/allow")
    public Map<String, Object> allowUser(@PathVariable String docId, @RequestBody AllowRequest body, HttpServletRequest request) throws Exception {
        String ownerId = (String) request.getAttribute("userId");
        rag.allowUser(docId, ownerId, body.username());
        return Map.of("document", docId, "allowedUser", body.username(), "owner", ownerId);
    }

    // Removes another user's read access to an owned document
    @DeleteMapping("/documents/{docId}/allow/{username}")
    public Map<String, Object> revokeUser(@PathVariable String docId, @PathVariable String username, HttpServletRequest request) {
        String ownerId = (String) request.getAttribute("userId");
        rag.revokeUser(docId, ownerId, username);
        return Map.of("document", docId, "removedUser", username, "owner", ownerId);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<String> handleFileTooLarge(MaxUploadSizeExceededException e) {
        return ResponseEntity.status(400).body("File exceeds 5MB limit.");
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
    public ResponseEntity<String> handleAuthError(ConnectionException e) {
        return ResponseEntity.status(e.getStatusCode()).body(e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<String> handleError(Exception e) {
        System.err.println("Ingest error: " + e.getMessage());
        return ResponseEntity.status(500).body("Something went wrong on our side. Please try again.");
    } 
}
