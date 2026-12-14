"""Index answers by their session question (migration 0040).

Deleting a course, a faculty or a user deletes session questions, and for each of them the
database looks for its answers. Without this index every lookup read the whole answers table.
"""

from alembic import op

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_answers_quiz_question_id", "answers", ["quiz_question_id"])


def downgrade() -> None:
    op.drop_index("ix_answers_quiz_question_id", table_name="answers")
