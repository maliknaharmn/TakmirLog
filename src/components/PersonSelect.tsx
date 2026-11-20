import React from 'react';
import { sanitizePersonName } from '../shared/evaluation.ts';

interface PersonSelectProps {
  value: string;
  onChange: (value: string) => void;
  takmirList: string[];
  guestList: string[];
  allowKhatib?: boolean;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export const PersonSelect: React.FC<PersonSelectProps> = ({
  value,
  onChange,
  takmirList,
  guestList,
  allowKhatib = false,
  placeholder = '— Pilih Petugas —',
  id,
  disabled = false,
  className = '',
}) => {
  const cleanVal = sanitizePersonName(value);
  const filteredGuests = allowKhatib
    ? guestList
    : guestList.filter((n) => n.toLowerCase() !== 'khatib' && n.toLowerCase() !== 'khotib');
  const inTakmir = takmirList.some((n) => n.toLowerCase() === cleanVal.toLowerCase());
  const inGuest = filteredGuests.some((n) => n.toLowerCase() === cleanVal.toLowerCase());
  const isCustomExisting = Boolean(cleanVal) && !inTakmir && !inGuest;

  return (
    <select
      id={id}
      disabled={disabled}
      value={cleanVal}
      onChange={(e) => onChange(sanitizePersonName(e.target.value))}
      className={`w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 ${className}`}
    >
      <option value="">{placeholder}</option>
      {isCustomExisting && (
        <optgroup label="Terisi Saat Ini">
          <option value={cleanVal}>{cleanVal}</option>
        </optgroup>
      )}
      <optgroup label="12 Takmir Muda">
        {takmirList.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Imam &amp; Petugas Tamu">
        {filteredGuests.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </optgroup>
    </select>
  );
};
