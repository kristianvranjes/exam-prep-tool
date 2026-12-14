from datetime import UTC, datetime

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.database import Base
from app.models import User


def delete_account(db: Session, user: User) -> None:
    """Delete what is only this person's; questions, units and reports stay, without their name.

    Content others practise on points at the account (ON DELETE RESTRICT), so the row stays, but
    holds nothing about the person and can never sign in. The same e-mail or Google account can
    start over as a new user.
    """
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            # CASCADE is how the schema marks personal rows: quizzes, progress, memberships…
            if any(
                key.column is User.__table__.c.id and key.ondelete == "CASCADE"
                for key in column.foreign_keys
            ):
                db.execute(delete(table).where(column == user.id))
    user.email = f"deleted-{user.id}@deleted.invalid"
    user.display_name = "Izbrisani korisnik"
    user.password_hash = ""
    user.google_sub = None
    user.is_active = False
    user.sessions_valid_after = datetime.now(UTC)
    db.commit()
