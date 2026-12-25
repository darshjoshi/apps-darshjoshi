from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import model_validator
from typing import List, Union, Any


class Settings(BaseSettings):
    # API Configuration
    API_V1_STR: str = "/api"
    PROJECT_NAME: str = "Apps Dashboard API"

    # CORS Configuration - accepts both string and list
    BACKEND_CORS_ORIGINS: Union[str, List[str]] = "http://localhost:3000,http://localhost:8000,https://apps.darshjoshi.com"

    @model_validator(mode='before')
    @classmethod
    def parse_cors_origins(cls, values: Any) -> Any:
        """Parse CORS origins from comma-separated string to list"""
        if isinstance(values, dict):
            cors_origins = values.get('BACKEND_CORS_ORIGINS')
            if isinstance(cors_origins, str):
                values['BACKEND_CORS_ORIGINS'] = [
                    origin.strip() for origin in cors_origins.split(",")
                ]
        return values

    # Database Configuration (uncomment and configure as needed)
    # DATABASE_URL: str = "postgresql://user:password@localhost/dbname"
    # MONGODB_URL: str = "mongodb://localhost:27017"
    # MONGODB_DB_NAME: str = "apps_db"

    # Environment
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Security
    SECRET_KEY: str = "your-secret-key-change-in-production"
    API_KEY: str = ""  # Optional: Set to enable API key authentication
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    # OpenAI Configuration
    OPENAI_API_KEY: str = ""  # Required for ATS Boss resume analysis

    # Adzuna, the wider job list in Job Search X-Ray. Without a key that list stays off.
    # Free key: https://developer.adzuna.com/signup
    ADZUNA_APP_ID: str = ""
    ADZUNA_APP_KEY: str = ""
    # The free plan allows about 2,500 requests a month. Your account page shows your own limits.
    ADZUNA_DAILY_LIMIT: int = 80
    ADZUNA_MINUTE_LIMIT: int = 25
    # So one visitor cannot use up the day for everyone. Searches answered from memory do not count.
    ADZUNA_VISITOR_LIMIT: int = 20

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
        extra="allow"
    )


settings = Settings()
