/** Download rows as a dated file, a line of JSON each. */
export const downloadJsonLines = (name: string, rows: readonly object[]): void => {
  const text = rows.map((row) => JSON.stringify(row)).join("\n") + "\n"
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([text], { type: "application/x-ndjson" }))
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.jsonl`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
