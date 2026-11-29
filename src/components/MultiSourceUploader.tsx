import React, { useRef, useState } from 'react';
import { Camera, Cloud, FolderOpen, Image as ImageIcon, Loader2, Settings2, Upload } from 'lucide-react';
import {
  fileToUploadedSource,
  isGooglePickerConfigured,
  pickFileFromGoogle,
  type GooglePickerMode,
} from '../services/googlePicker';
import { useImmo } from '../store/useImmoStore';
import type { UploadedSourceFile } from '../types/immo';
import { isAndroidDevice } from '../utils/format';

interface MultiSourceUploaderProps {
  onFileSelected: (file: UploadedSourceFile) => void;
  onOpenSettings?: () => void;
  compact?: boolean;
  label?: string;
  disabled?: boolean;
}

export function MultiSourceUploader({
  onFileSelected,
  onOpenSettings,
  compact = false,
  label,
  disabled = false,
}: MultiSourceUploaderProps) {
  const { settings, showToast } = useImmo();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [loadingSource, setLoadingSource] = useState<string | null>(null);
  const [pickerHintMode, setPickerHintMode] = useState<GooglePickerMode | null>(null);

  const android = isAndroidDevice();
  const pickerReady = isGooglePickerConfigured({
    clientId: settings.googleClientId,
    apiKey: settings.googlePickerApiKey,
  });

  const handleLocalFiles = async (
    files: FileList | null,
    quelle: UploadedSourceFile['quelle']
  ) => {
    const file = files?.[0];
    if (!file) return;
    setLoadingSource(quelle);
    setPickerHintMode(null);
    try {
      const uploaded = await fileToUploadedSource(file, quelle);
      onFileSelected(uploaded);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Datei konnte nicht geladen werden', 'red');
    } finally {
      setLoadingSource(null);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGooglePick = async (mode: GooglePickerMode) => {
    if (!pickerReady) {
      setPickerHintMode(mode);
      return;
    }
    setPickerHintMode(null);
    setLoadingSource(mode);
    try {
      const picked = await pickFileFromGoogle(mode, {
        clientId: settings.googleClientId,
        apiKey: settings.googlePickerApiKey,
      });
      if (picked) {
        onFileSelected(picked);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Picker Fehler';
      if (msg === 'GOOGLE_PICKER_NOT_CONFIGURED') {
        setPickerHintMode(mode);
      } else {
        showToast(msg, 'red');
      }
    } finally {
      setLoadingSource(null);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    await handleLocalFiles(e.dataTransfer.files, 'DATEI');
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`rounded-2xl border transition-all ${
        isDragging
          ? 'border-[#FACC15] bg-[#EAB308]/10'
          : 'border-[#262E42] bg-[#0E121B]/80'
      } ${compact ? 'p-3' : 'p-4'}`}
    >
      {/* Versteckte Inputs: Android Kamera vs. MacBook Bildauswahl, und Android Dateimanager ohne image/*-Zwang */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        {...(android ? { capture: 'environment' as const } : {})}
        className="hidden"
        onChange={(e) => void handleLocalFiles(e.target.files, 'KAMERA')}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={
          android
            ? '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf,*/*'
            : '.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf,image/*'
        }
        className="hidden"
        onChange={(e) => void handleLocalFiles(e.target.files, 'DATEI')}
      />

      {label && (
        <div className="mb-2.5 flex items-center justify-between text-xs text-slate-400">
          <span className="font-medium text-slate-300">{label}</span>
          <span className="hidden items-center gap-1 text-[11px] text-slate-500 md:inline-flex">
            <Upload className="h-3 w-3" /> Drag &amp; Drop aktiv
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          type="button"
          disabled={disabled || loadingSource !== null}
          onClick={() => cameraInputRef.current?.click()}
          className="flex items-center justify-center gap-2 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2.5 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98] disabled:opacity-50"
        >
          {loadingSource === 'KAMERA' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
          ) : (
            <Camera className="h-4 w-4 text-[#EAB308]" />
          )}
          <span className="truncate">Kamera / Foto</span>
        </button>

        <button
          type="button"
          disabled={disabled || loadingSource !== null}
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center justify-center gap-2 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2.5 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98] disabled:opacity-50"
        >
          {loadingSource === 'DATEI' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
          ) : (
            <FolderOpen className="h-4 w-4 text-[#EAB308]" />
          )}
          <span className="truncate">Lokale Datei</span>
        </button>

        <button
          type="button"
          disabled={disabled || loadingSource !== null}
          onClick={() => void handleGooglePick('PHOTOS')}
          className="flex items-center justify-center gap-2 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2.5 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98] disabled:opacity-50"
        >
          {loadingSource === 'PHOTOS' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
          ) : (
            <ImageIcon className="h-4 w-4 text-[#EAB308]" />
          )}
          <span className="truncate">Google Fotos</span>
        </button>

        <button
          type="button"
          disabled={disabled || loadingSource !== null}
          onClick={() => void handleGooglePick('DRIVE')}
          className="flex items-center justify-center gap-2 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2.5 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98] disabled:opacity-50"
        >
          {loadingSource === 'DRIVE' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
          ) : (
            <Cloud className="h-4 w-4 text-[#EAB308]" />
          )}
          <span className="truncate">Google Drive</span>
        </button>
      </div>

      {/* Sauberer Konfigurationshinweis + nahtloser Fallback auf lokalen Upload */}
      {pickerHintMode && (
        <div className="mt-3 flex flex-col gap-2 rounded-xl border border-[#EAB308]/40 bg-[#EAB308]/10 p-3 text-xs text-slate-200 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="font-semibold text-[#FACC15]">
              {pickerHintMode === 'PHOTOS' ? 'Google Fotos' : 'Google Drive'} Picker nicht konfiguriert.
            </span>{' '}
            Hinterlege <code className="text-[11px] text-[#FACC15]">Client-ID</code> &amp;{' '}
            <code className="text-[11px] text-[#FACC15]">Picker API Key</code> – oder lade direkt lokal hoch.
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAB308]/50 bg-[#141925] px-2.5 py-1.5 text-[11px] font-medium text-[#FACC15] hover:bg-[#EAB308]/20"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Keys eintragen
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPickerHintMode(null);
                fileInputRef.current?.click();
              }}
              className="rounded-lg bg-[#EAB308] px-2.5 py-1.5 text-[11px] font-semibold text-[#090B10] hover:bg-[#FACC15]"
            >
              Lokal wählen
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
