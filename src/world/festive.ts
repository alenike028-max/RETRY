/** From 8 December, when Italian homes put up the tree, to Epiphany on 6 January. */
export function isFestive(date: Date): boolean {
  const [month, day] = [date.getMonth(), date.getDate()];
  return (month === 11 && day >= 8) || (month === 0 && day <= 6);
}
