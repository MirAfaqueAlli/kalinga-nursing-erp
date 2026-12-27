/** "Quarterly, 4 instalments". */
export const planText = (p: { name: string; count: number }) => `${p.name}, ${p.count === 1 ? "all at once" : `${p.count} instalments`}`;
