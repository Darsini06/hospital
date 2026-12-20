import React from 'react';
import { getOffsetDateString } from '../../utils/date';

const QUICK_DATE_PRESETS = [
  { days: 0, label: 'Today' },
  { days: 1, label: 'In 1 Day' },
  { days: 2, label: 'In 2 Days' },
  { days: 3, label: 'In 3 Days' },
  { days: 7, label: 'In 1 Week' },
];

/**
 * Quick relative-date preset buttons rendered below a Follow-Up Date input.
 * Clicking a button computes today + N days and updates the date input above.
 */
export default function FollowUpDatePresets({ value = '', onSelect }) {
  return (
    <div className="crm-date-preset-row">
      {QUICK_DATE_PRESETS.map((preset) => {
        const targetDate = getOffsetDateString(preset.days);
        const isActive = value === targetDate;
        return (
          <button
            key={preset.days}
            type="button"
            className={`crm-date-preset-btn ${isActive ? 'crm-date-preset-btn--active' : ''}`}
            onClick={() => onSelect(targetDate)}
            title={`Set follow-up date to ${targetDate}`}
          >
            {preset.label}
          </button>
        );
      })}
    </div>
  );
}
