type SubscriberCsvRow = Readonly<{
  email: string;
  locale: string;
  createdAt: string;
  confirmedAt: string;
  unsubscribeUrl: string;
  sources: string;
}>;

const COLUMNS: readonly (keyof SubscriberCsvRow)[] = [
  "email",
  "locale",
  "createdAt",
  "confirmedAt",
  "unsubscribeUrl",
  "sources",
];

// A spreadsheet runs a cell starting with one of these characters as a formula.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

const cell = (value: string): string => {
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export const subscribersCsv = (rows: readonly SubscriberCsvRow[]): string =>
  [COLUMNS.map(String), ...rows.map((row) => COLUMNS.map((column) => cell(row[column])))]
    .map((cells) => `${cells.join(",")}\r\n`)
    .join("");
