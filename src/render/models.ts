export function renderProfile(
  { hardwareConcurrency, deviceMemory }: { hardwareConcurrency?: number; deviceMemory?: number },
  softwareGPU = false,
) {
  const lite = softwareGPU || (hardwareConcurrency ?? Infinity) <= 4 || (deviceMemory ?? Infinity) <= 4;
  return { lite, maxPixelRatio: lite ? 1.25 : 2, shadowSize: lite ? 512 : 1024 };
}

type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };

export function canUpgrade(connection: Connection | undefined, previewMs: number) {
  if (connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "")) return false;
  // Browser downlink estimates fluctuate even on a stable 4G connection.
  if ((connection?.downlink ?? 0) >= 3) return true;
  return (connection?.downlink == null || connection.effectiveType === "4g") && previewMs < 3800;
}
