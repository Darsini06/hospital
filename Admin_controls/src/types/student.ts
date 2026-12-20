export type TimestampLike = Date | string | number;

export interface CompletedCourseEntry {
  course: string;
  specialization?: string;
  collegeName: string;
  universityName?: string;
  completionYear?: string;
}

/**
 * Student entity representation in local static storage.
 */
export interface Student {
  id: string;

  fullName: string;
  dateOfBirth: string;
  gender: string;

  mobileNumber: string;
  email: string;

  collegeName: string;
  universityName: string;
  course: "BPT" | "MPT";
  specialization?: string;
  academicYear: string;
  semester: string;
  registerNumber?: string;

  // New fields
  completedCourses?: CompletedCourseEntry[];
  isWorking?: boolean;
  workplaceName?: string;
  workType?: 'Full-time' | 'Part-time' | '';
  interestedInPTP?: boolean;
  batch?: string;

  invitationId: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

export type StudentFormData = Omit<Student, 'id' | 'createdAt' | 'updatedAt'>;

export interface StudentFilters {
  search?: string;
  course?: 'ALL' | 'BPT' | 'MPT';
  collegeName?: string;
  academicYear?: string;
  batch?: string;
}
