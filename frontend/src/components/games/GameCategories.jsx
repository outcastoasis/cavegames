import { ChevronDown, Tag } from "lucide-react";
import { categoryGroups } from "../../utils/gameCategories";
import "../../styles/components/GameCategories.css";

export function GameCategoryLabels({ game, showUnassigned = false }) {
  const categories = game?.categories || [];
  if (categories.length) return <div className="game-category-labels">{categories.map((category) => (
    <span className="game-category-label" key={category._id}>{category.name}{category.archived && " · Archiviert"}</span>
  ))}</div>;
  if (game?.category && !Array.isArray(game.categoryIds)) return <span className="game-category-legacy">{game.category}{showUnassigned && " · Zuordnung offen"}</span>;
  return showUnassigned ? <span className="game-category-legacy">Ohne Kategorie</span> : null;
}

export function CategoryFilter({ categories, value, onChange }) {
  return <label className="game-category-filter">
    <Tag size={18} aria-hidden="true" />
    <select aria-label="Nach Kategorie filtern" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Alle Kategorien</option>
      <option value="unassigned">Ohne Kategorie</option>
      {categoryGroups.map((group) => <optgroup key={group.value} label={group.label}>
        {categories.filter((item) => item.group === group.value).map((category) => <option key={category._id} value={category._id}>{category.name}{category.archived ? " (archiviert)" : ""}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

export function CategoryPicker({ categories, selected, onChange, disabled = false, legacy }) {
  const selectedCategories = categories.filter((category) => selected.includes(category._id));
  return <div className="game-category-picker">
    <details className="game-disclosure">
      <summary><Tag size={17} aria-hidden="true" /><span>Kategorien{selected.length ? ` (${selected.length})` : ""}</span><ChevronDown size={18} aria-hidden="true" /></summary>
      <div className="game-category-options">
        {categories.length === 0 && <p className="game-category-legacy">Noch keine Kategorien verfügbar.</p>}
        {categoryGroups.map((group) => {
          const options = categories.filter((category) => category.group === group.value && (!category.archived || selected.includes(category._id)));
          return options.length > 0 && <fieldset key={group.value} disabled={disabled}>
            <legend>{group.label}</legend>
            {options.map((category) => <label className="game-category-choice" key={category._id}>
              <input type="checkbox" checked={selected.includes(category._id)} onChange={(event) => onChange(event.target.checked ? [...selected, category._id] : selected.filter((id) => id !== category._id))} />
              <span>{category.name}{category.archived && " (archiviert)"}</span>
            </label>)}
          </fieldset>;
        })}
      </div>
    </details>
    {selectedCategories.length > 0 && <GameCategoryLabels game={{ categories: selectedCategories }} />}
    {legacy && <span className="game-category-legacy">Bisherige Kategorie: {legacy}</span>}
  </div>;
}

export function GameDescription({ description }) {
  if (!description?.trim()) return null;
  return <details className="game-disclosure game-description">
    <summary><span>Spielbeschreibung</span><ChevronDown size={18} aria-hidden="true" /></summary>
    <p>{description}</p>
  </details>;
}
