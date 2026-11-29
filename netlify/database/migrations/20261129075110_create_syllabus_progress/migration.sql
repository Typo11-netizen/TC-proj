CREATE TABLE "syllabus_progress" (
	"browser_id" uuid,
	"topic_id" text,
	CONSTRAINT "syllabus_progress_pkey" PRIMARY KEY("browser_id","topic_id")
);
