from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import Settings


class Base(DeclarativeBase):
    pass


from app.models import (  # noqa: E402,F401
    ai_job,
    concept,
    course,
    course_membership,
    faculty,
    faculty_creator,
    faculty_moderator,
    material,
    material_chunk,
    material_section,
    material_storage_cleanup,
    question,
    question_edit_suggestion,
    question_favorite,
    question_report,
    quiz,
    study_plan,
    user,
    user_preferences,
    user_question_progress,
)


def make_engine(settings: Settings) -> Engine:
    return create_engine(
        settings.database_url, pool_pre_ping=True, connect_args={"connect_timeout": 3}
    )


engine = make_engine(Settings())
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
