import { MenuRadioGroup } from "~/components/ui/menu";
import { DockCommandRadioItem, MenuRow } from "../writing/dockChrome";
import { WritingDirectionIcon } from "../writing/WritingDirectionIcon";
import { useGT } from "gt-react";
export function DirectionChoices({
  selected,
  disabled,
  choose,
}: {
  selected: string;
  disabled: boolean;
  choose: (direction: "ltr" | "rtl") => void;
}) {
  const gt = useGT();
  return (
    <MenuRadioGroup value={selected}>
      {(["ltr", "rtl"] as const).map((direction) => (
        <DockCommandRadioItem
          key={direction}
          value={direction}
          aria-label={direction === "ltr" ? gt`Left to right` : gt`Right to left`}
          disabled={disabled}
          onClick={() => choose(direction)}
        >
          <MenuRow
            icon={<WritingDirectionIcon direction={direction} />}
            label={direction.toUpperCase()}
          />
        </DockCommandRadioItem>
      ))}
    </MenuRadioGroup>
  );
}
