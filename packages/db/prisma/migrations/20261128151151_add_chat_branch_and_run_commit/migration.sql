/*
  Warnings:

  - Added the required column `baseBranch` to the `Chat` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Chat" ADD COLUMN     "baseBranch" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Run" ADD COLUMN     "startCommitSha" TEXT;
