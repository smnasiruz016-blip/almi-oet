-- RR-472: the patient's spoken lines, the learner's study plan, and the vocabulary reviews.
--
-- EXPAND ONLY. Three new tables; no existing table, column or row is altered, so the deployment running now keeps working
-- before and after this is applied, and dropping the three tables is a complete rollback.

-- One row per Speaking card (480). Content, not learner data: filled by scripts/content/insert-patient-scripts.ts (create-only).
CREATE TABLE "OetPatientScript" (
    "id" TEXT NOT NULL,
    "itemSlug" TEXT NOT NULL,
    "voice" JSONB NOT NULL,
    "childVoice" JSONB,
    "lines" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OetPatientScript_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OetPatientScript_itemSlug_key" ON "OetPatientScript"("itemSlug");

-- One row per learner: the exam date and the grade they need. The weekly plan itself is computed, never stored.
CREATE TABLE "OetStudyPlan" (
    "userId" TEXT NOT NULL,
    "examDate" TIMESTAMP(3) NOT NULL,
    "targetGrade" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OetStudyPlan_pkey" PRIMARY KEY ("userId")
);
ALTER TABLE "OetStudyPlan" ADD CONSTRAINT "OetStudyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One row per learner and word: which box it is in, when it is due, how often it was missed.
CREATE TABLE "OetVocabReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "profession" "OetProfession" NOT NULL,
    "term" TEXT NOT NULL,
    "box" INTEGER NOT NULL DEFAULT 0,
    "reviews" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "missed" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OetVocabReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OetVocabReview_userId_profession_term_key" ON "OetVocabReview"("userId", "profession", "term");
CREATE INDEX "OetVocabReview_userId_profession_dueAt_idx" ON "OetVocabReview"("userId", "profession", "dueAt");
ALTER TABLE "OetVocabReview" ADD CONSTRAINT "OetVocabReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
