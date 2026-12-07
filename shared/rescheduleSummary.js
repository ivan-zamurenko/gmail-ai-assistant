/** Additive summary shared by popup and both queue entry points. */
export function protectedSenderSummary(result) {
  const food = result?.protectedSkipped?.food ?? 0;
  const pharma = result?.protectedSkipped?.pharma ?? 0;
  return food + pharma ? ` | 🛡️ Protected skipped: ${food + pharma} (🥑 Food: ${food}, 💊 Pharma: ${pharma})` : '';
}
