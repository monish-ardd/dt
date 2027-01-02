import type { SimulatedScanRecord } from '../types';
import { apiClient } from '../lib/api';

export type ScanOutcome = 'VERIFIED' | 'NOT VERIFIED';

export interface ScannerReadRequest {
  token: string;
  outcome: ScanOutcome;
  studentId?: string;
  deviceId?: string;
}

/**
 * Hardware-agnostic scanner adapter contract.
 * Currently backed by SimulatedScannerDriver until physical ESP32/WebSerial
 * scanner hardware is attached in production.
 */
export interface HardwareScannerDriver {
  readonly mode: 'HARDWARE_SIMULATION' | 'PHYSICAL_HARDWARE';
  readonly scanDurationMs: number;
  executeScan(request: ScannerReadRequest): Promise<SimulatedScanRecord>;
  confirmBoarding(token: string, scanId: string): Promise<{ scan: SimulatedScanRecord; boardingRecordId: string }>;
}

export class SimulatedScannerDriver implements HardwareScannerDriver {
  public readonly mode = 'HARDWARE_SIMULATION' as const;
  public readonly scanDurationMs = 3000;

  public async executeScan(request: ScannerReadRequest): Promise<SimulatedScanRecord> {
    return apiClient.triggerSimulatedScan(request.token, {
      outcome: request.outcome,
      studentId: request.studentId,
      deviceId: request.deviceId,
    });
  }

  public async confirmBoarding(
    token: string,
    scanId: string
  ): Promise<{ scan: SimulatedScanRecord; boardingRecordId: string }> {
    return apiClient.confirmSimulatedBoarding(token, scanId);
  }
}

export const activeScannerDriver: HardwareScannerDriver = new SimulatedScannerDriver();
