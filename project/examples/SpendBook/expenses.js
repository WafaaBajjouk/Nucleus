const categories = ['Food', 'Home', 'Transport', 'Study', 'Fun'];

// Money is kept in whole cents, so totals never drift.
function parseExpense(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 60)
    throw Error('Write a description of up to 60 characters.');
  if (
    typeof input.amount !== 'string' ||
    !/^\d{1,6}([.,]\d{1,2})?$/.test(input.amount.trim())
  )
    throw Error('Write an amount such as 12.50.');
  const cents = Math.round(Number(input.amount.trim().replace(',', '.')) * 100);
  if (cents < 1) throw Error('The amount must be more than zero.');
  if (!categories.includes(input.category)) throw Error('Choose a category.');
  return { label, cents, category: input.category };
}

function summarize(expenses) {
  const byCategory = Object.fromEntries(categories.map((name) => [name, 0]));
  for (const { category, cents } of expenses) byCategory[category] += cents;
  return {
    total: expenses.reduce((sum, { cents }) => sum + cents, 0),
    byCategory,
  };
}

module.exports = { categories, parseExpense, summarize };
