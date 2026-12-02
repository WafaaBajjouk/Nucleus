const node = (id) => document.querySelector(`#${id}`);
const money = (cents) => `€${(cents / 100).toFixed(2)}`;

function row(...parts) {
  const item = document.createElement('li');
  item.append(
    ...parts.map((part) => {
      if (typeof part !== 'string') return part;
      const text = document.createElement('span');
      text.textContent = part;
      return text;
    }),
  );
  return item;
}

async function call(url, options) {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

async function run(task) {
  try {
    node('message').textContent = '';
    await task();
    const state = await call('/api/expenses');
    node('total').textContent = money(state.total);
    if (!node('category').options.length)
      node('category').append(
        ...state.categories.map((name) => new Option(name)),
      );
    node('totals').replaceChildren(
      ...Object.entries(state.byCategory)
        .filter(([, cents]) => cents)
        .map(([name, cents]) => row(name, money(cents))),
    );
    node('list').replaceChildren(
      ...state.expenses.map((expense) => {
        const remove = document.createElement('button');
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete ${expense.label}`);
        remove.onclick = () =>
          run(() => call(`/api/expenses/${expense.id}`, { method: 'DELETE' }));
        return row(expense.label, expense.category, money(expense.cents), remove);
      }),
    );
  } catch (error) {
    node('message').textContent = error.message;
  }
}

node('form').onsubmit = (event) => {
  event.preventDefault();
  run(async () => {
    await call('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        label: node('label').value,
        amount: node('amount').value,
        category: node('category').value,
      }),
    });
    node('label').value = '';
    node('amount').value = '';
  });
};
run(async () => {});
