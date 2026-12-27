type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };

export function canUpgrade(connection: Connection | undefined, previewMs: number) {
  if (connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "")) return false;
  // The 1.5 MB preview doubles as a bandwidth sample on browsers without Network Information.
  return connection?.downlink != null ? connection.downlink >= 3 : previewMs < 3800;
}
