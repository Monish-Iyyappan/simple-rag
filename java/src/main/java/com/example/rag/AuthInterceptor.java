package com.example.rag;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class AuthInterceptor implements HandlerInterceptor{
    private final AuthService authService;

    public AuthInterceptor(AuthService authService){
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception{
        if("OPTIONS".equalsIgnoreCase(request.getMethod())){
            return true;
        }

        String path = request.getRequestURI();

        try{
            if("/health".equals(path)){
                RateLimiter.checkLimit("health:" + request.getRemoteAddr());
                return true;
            }

            if("/login".equals(path) || "/register".equals(path)){
                RateLimiter.checkLimit("auth:" + request.getRemoteAddr());
                return true;
            }

            String userId = authService.verifyAuthHeader(request.getHeader("Authorization"));
            RateLimiter.checkLimit(userId);
            if ("/ask-image".equals(path)) {
                RateLimiter.checkLimit("image:" + userId);
            }
            request.setAttribute("userId", userId);
            return true;
        } catch(ConnectionException e){
            response.setStatus(e.getStatusCode());
            response.getWriter().write(e.getMessage());
            return false;
        } catch(RateLimitException e){
            response.setStatus(429);
            response.getWriter().write(e.getMessage());
            return false;
        }
    }
}