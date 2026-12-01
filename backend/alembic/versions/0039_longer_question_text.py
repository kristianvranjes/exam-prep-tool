"""Longer question text: a stem may hold a table or a block of code (migration 0039).

The stem limit rises from 400 to 2000 characters. The two unique indexes on the normalized stem
keyed the whole text, and a B-tree entry cannot exceed about 2700 bytes, so they now key its
md5: the same duplicates are refused, with a key of 32 bytes whatever the length.
"""

from sqlalchemy import text

from alembic import op

revision = "0039"
down_revision = "0038"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
DROP INDEX uq_question_creator_active_stem;
CREATE UNIQUE INDEX uq_question_creator_active_stem
    ON questions (course_id, created_by_user_id, md5(normalized_stem)) WHERE status != 'ARCHIVED';
DROP INDEX uq_question_approved_stem;
CREATE UNIQUE INDEX uq_question_approved_stem
    ON questions (course_id, md5(normalized_stem)) WHERE status = 'APPROVED';
ALTER TABLE questions DROP CONSTRAINT ck_question_stem;
ALTER TABLE questions ADD CONSTRAINT ck_question_stem
    CHECK (length(btrim(stem)) > 0 AND char_length(stem) <= 2000);
""")


def downgrade() -> None:
    if op.get_bind().scalar(text("SELECT count(*) FROM questions WHERE char_length(stem) > 400")):
        raise RuntimeError("Cannot downgrade: stems longer than 400 characters exist; shorten them")
    op.execute("""
ALTER TABLE questions DROP CONSTRAINT ck_question_stem;
ALTER TABLE questions ADD CONSTRAINT ck_question_stem
    CHECK (length(btrim(stem)) > 0 AND char_length(stem) <= 400);
DROP INDEX uq_question_approved_stem;
CREATE UNIQUE INDEX uq_question_approved_stem
    ON questions (course_id, normalized_stem) WHERE status = 'APPROVED';
DROP INDEX uq_question_creator_active_stem;
CREATE UNIQUE INDEX uq_question_creator_active_stem
    ON questions (course_id, created_by_user_id, normalized_stem) WHERE status != 'ARCHIVED';
""")
