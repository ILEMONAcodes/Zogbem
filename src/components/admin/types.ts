import type { RideRequestStatus, RiderApprovalStatus } from '@/types/database';
import type { GeoJsonPolygon, ZoneWardAssociation } from '@/lib/admin/zones';
import type { AdminGeographyCatalogueResponse } from '@/lib/admin/geography';

export type AdminGeographyCatalogueState = AdminGeographyCatalogueResponse;

export type AdminSectionId =
  | 'overview'
  | 'riders'
  | 'applications'
  | 'landmarks'
  | 'zones'
  | 'route-fares'
  | 'zone-fares'
  | 'rides'
  | 'audit'
  | 'settings';

export interface AdminRiderRow {
  profileId: string;
  fullName: string;
  phoneMasked: string;
  approvalStatus: RiderApprovalStatus;
  plateNumber: string | null;
  bikeModel: string | null;
  isOnline: boolean;
  createdAt: string;
}

export interface AdminApplicationRow {
  id: string;
  applicantName: string;
  phoneMasked: string;
  email: string;
  verificationStage:
    | 'contact_pending'
    | 'eligibility_review'
    | 'ready_for_approval'
    | 'rejected';
  plateNumber: string | null;
  submittedAt: string;
}

export interface AdminLandmarkRow {
  id: string;
  name: string;
  zoneName: string;
  landmarkType: string;
  latitude: number;
  longitude: number;
  isVerified: boolean;
  isActive: boolean;
}

export interface AdminZoneRow {
  id: string;
  code: string;
  pilotAreaCode: string;
  name: string;
  description: string | null;
  boundaryGeojson: GeoJsonPolygon | null;
  hasValidBoundary: boolean;
  vertexCount: number;
  linkedLandmarksCount: number;
  wardLinks: ZoneWardAssociation[];
  isActive: boolean;
  createdByAdminId: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRouteFareRow {
  id: string;
  originLandmarkName: string;
  destinationLandmarkName: string;
  minFareNgn: number;
  recommendedFareNgn: number;
  maxFareNgn: number;
  isActive: boolean;
}

export interface AdminZoneFareRow {
  id: string;
  originZoneName: string;
  destinationZoneName: string;
  minFareNgn: number;
  recommendedFareNgn: number;
  maxFareNgn: number;
  isActive: boolean;
}

export interface AdminRideRow {
  id: string;
  referenceCode: string;
  status: RideRequestStatus;
  pickupAreaLabel: string;
  destinationLabel: string;
  customerMaskedContact: string;
  riderName: string | null;
  proposedFareNgn: number;
  agreedFareNgn: number | null;
  createdAt: string;
}

export interface AdminAuditRow {
  id: string;
  action: string;
  targetTable: string;
  targetId: string | null;
  adminLabel: string;
  reason: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  createdAt: string;
}

export function formatAdminNaira(amount: number): string {
  return `₦${amount.toLocaleString('en-NG')}`;
}
