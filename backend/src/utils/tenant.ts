import { AppError } from "./errors";

/**
 * Ensures a loaded hospital-owned record exists and belongs to the authenticated user's hospital.
 * Throws 404 to prevent cross-hospital ID enumeration.
 */
export function assertSameHospital<T extends { hospital_id: string }>(
  record: T | null | undefined,
  hospitalId: string,
  label = "Record"
): T {
  if (!record || record.hospital_id !== hospitalId) {
    throw new AppError(`${label} not found`, 404);
  }
  return record;
}
