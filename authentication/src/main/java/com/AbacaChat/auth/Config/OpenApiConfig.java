package com.AbacaChat.auth.Config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI customOpenAPI() {
        return new OpenAPI()
                .info(new Info()
                        .title("Authentication Microservice API")
                        .version("1.0.0")
                        .description("API responsável pela autenticação de usuários e emissão/validação de JWT no AbacaChat."));
    }
}
