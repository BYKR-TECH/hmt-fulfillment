/** Percent change of the last 7 days against the 7 before; null when there is no baseline. */
export function weekOverWeek(rows, key) {
	const sum = (list) => list.reduce((total, row) => total + (Number(row[key]) || 0), 0);
	const current = sum(rows.slice(-7));
	const previous = sum(rows.slice(-14, -7));
	if (!previous) return null;
	return ((current - previous) / previous) * 100;
}
