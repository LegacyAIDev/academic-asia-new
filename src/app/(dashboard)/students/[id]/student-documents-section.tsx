"use client"

import type { DocumentCategory } from "@/lib/supabase/queries/cached-lists"
import { DocumentManager } from "@/components/features/document-manager"
import {
  uploadStudentDocuments, renameStudentDocument,
  deleteStudentDocument, getDocumentSignedUrl,
} from "@/lib/supabase/actions/student-documents"
import type { StudentDocumentRecord } from "@/lib/supabase/queries/student-resume-profile"

/** Filed elsewhere, not as a student's own documents: school exam papers, and access documents on the exam desk. */
const HIDDEN_CATEGORIES = ["exam_paper", "exam_access_document"]

/** Student document manager — thin wrapper over the shared DocumentManager. */
export function StudentDocumentsSection({
  studentId, documents, categories, canWrite,
}: {
  studentId: string
  documents: StudentDocumentRecord[]
  categories: DocumentCategory[]
  /** Read-only staff can download only. */
  canWrite: boolean
}) {
  return (
    <DocumentManager
      categories={categories}
      ownerId={studentId}
      documents={documents}
      categorySections={["resume", "legal_documents", "other", "documents"]}
      hiddenCategoryCodes={HIDDEN_CATEGORIES}
      uploadAction={uploadStudentDocuments}
      renameAction={renameStudentDocument}
      deleteAction={deleteStudentDocument}
      signedUrlAction={getDocumentSignedUrl}
      getFilePath={(doc) => (doc as StudentDocumentRecord).file_path}
      canWrite={canWrite}
    />
  )
}
