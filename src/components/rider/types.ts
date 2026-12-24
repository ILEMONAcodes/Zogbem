import type { OfferStatus, RideRequestStatus } from '@/types/database';

export type RiderTab = 'dashboard' | 'history' | 'profile';

export type RiderAuthScreen = 'R04' | 'R02';

export type RiderRideStage =
  | 'R05'
  | 'R06'
  | 'R07'
  | 'R08'
  | 'R09'
  | 'R10'
  | 'R11'
  | 'R12';

export interface RiderActiveRideView {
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
  matchedCustomerName: string | null;
  matchedCustomerPhone: string | null;
  expiresAt: string;
}

export interface RiderHistoryItem {
  id: string;
  referenceCode: string;
  status: 'completed' | 'cancelled';
  pickupAreaLabel: string;
  destinationLabel: string;
  agreedFareNgn: number | null;
  occurredAt: string;
  cancellationNote: string | null;
}

export function formatRiderNaira(amount: number): string {
  return `₦${amount.toLocaleString('en-NG')}`;
}
