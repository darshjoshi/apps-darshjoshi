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

    # Headcount Labs finds employers' own listings for Job Search X-Ray. Without a key that part stays off.
    # Free key: https://headcountlabs.com/data/keys
    HEADCOUNT_API_KEY: str = ""
    # The free plan has 100,000 jobs a month, and new accounts 1,000 requests a day and 60 a minute.
    HEADCOUNT_DAILY_JOBS: int = 3200
    HEADCOUNT_DAILY_REQUESTS: int = 950
    HEADCOUNT_MINUTE_REQUESTS: int = 50
    # So one visitor cannot use up the day for everyone. A search takes one to four requests, sometimes more.
    HEADCOUNT_VISITOR_REQUESTS: int = 120

    model_config = SettingsConfigDict(
        env_file=".env",
        case_sensitive=True,
        extra="allow"
    )


settings = Settings()
