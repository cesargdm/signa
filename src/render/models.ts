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
  // The 500 KB preview doubles as a bandwidth sample on browsers without Network Information.
  return connection?.downlink != null ? connection.downlink >= 3 : previewMs < 3800;
}
