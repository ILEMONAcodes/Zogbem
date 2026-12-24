import type { OfferStatus, RideRequestStatus } from '@/types/database';

export type CustomerTab = 'home' | 'rides' | 'help' | 'profile';

export type CustomerDiscoveryStep = 'C01' | 'C02' | 'C03' | 'C04' | 'C05' | 'C06';

export type CustomerActiveStage =
  | 'C07'
  | 'C08'
  | 'C09'
  | 'C10'
  | 'C11'
  | 'C12'
  | 'C13'
  | 'C14';

export interface CustomerDestinationOption {
  id: string;
  name: string;
  zoneId: string;
  zoneName: string;
  addressNote: string | null;
}

export interface CustomerFareGuidanceBand {
  minFareNgn: number;
  recommendedFareNgn: number;
  maxFareNgn: number;
  source: 'route' | 'zone';
  directionLabel: string;
}

export interface CustomerRideDraft {
  pickupCoords: [number, number] | null;
  pickupNote: string;
  pickupConfirmed: boolean;
  destination: CustomerDestinationOption | null;
  guidance: CustomerFareGuidanceBand | null;
  proposedFareNgn: string;
}

export interface CustomerMatchedRiderSummary {
  firstName: string;
  vehicleType: 'okada';
  plateNumber: string | null;
  bikeModel: string | null;
  bikeColor: string | null;
  contactPhone: string | null;
}

export interface CustomerActiveRideView {
  id: string;
  status: RideRequestStatus;
  pickupArrived: boolean;
  pickupAreaLabel: string;
  exactPickupNote: string | null;
  destinationLabel: string;
  customerProposedFareNgn: number;
  riderCounterofferFareNgn: number | null;
  counterofferStatus: OfferStatus | null;
  agreedFareNgn: number | null;
  expiresAt: string;
  createdAt: string;
  cancelledByRole: 'customer' | 'rider' | 'admin' | null;
  cancellationReason: string | null;
  matchedRider: CustomerMatchedRiderSummary | null;
  feedbackSubmitted: boolean;
}

export interface CustomerHistoryItem {
  id: string;
  referenceCode: string;
  status: 'completed' | 'cancelled' | 'expired';
  pickupAreaLabel: string;
  destinationLabel: string;
  agreedFareNgn: number | null;
  proposedFareNgn: number;
  occurredAt: string;
  riderFirstName: string | null;
  cancellationSummary: string | null;
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString('en-NG')}`;
}
