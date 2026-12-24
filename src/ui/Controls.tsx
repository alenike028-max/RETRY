import type { Strings } from './i18n';

export function Controls({ text }: { text: Strings }) {
  const c = text.controls;
  const rows: readonly [label: string, keys: string, pad: string][] = [
    [c.throttle, 'W  ↑', 'RT / R2'],
    [c.brake, 'S  ↓', 'LT / L2'],
    [c.steer, 'A D  ← →', c.leftStick],
    [c.handbrake, c.space, 'A / ✕'],
    [c.shift, 'Q / E', 'LB RB / L1 R1'],
    [c.gearbox, 'G', ''],
    [c.reset, 'R', 'B / ○'],
    [c.camera, 'C', 'Y / △'],
    [c.mode, 'M', 'View / Create'],
    [c.sectors, '1 2 3 4', ''],
    [c.pause, 'P  Esc', 'Menu / Options'],
    [c.help, 'H', ''],
    [c.language, 'L', ''],
  ];
  return (
    <table className="controls">
      <caption>{c.heading}</caption>
      <thead>
        <tr>
          <td />
          <th scope="col">{c.keyboard}</th>
          <th scope="col">{c.pad}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, keys, pad]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{keys}</td>
            <td>{pad}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
