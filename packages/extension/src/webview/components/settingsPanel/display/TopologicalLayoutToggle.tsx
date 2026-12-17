import type { ReactElement } from 'react';
import { Label } from '../../ui/form/label';
import { Switch } from '../../ui/switch';

export function TopologicalLayoutToggle({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange(this: void, checked: boolean): void;
}): ReactElement {
  return (
    <div className="flex items-center justify-between py-0.5">
      <Label htmlFor="topological-layout" className="text-xs">
        Topological Layout
      </Label>
      <Switch
        id="topological-layout"
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
