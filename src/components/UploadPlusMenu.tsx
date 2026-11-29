import React, { useRef, useState } from 'react';
import { Camera, Cloud, FolderOpen, Image as ImageIcon, Loader2, Plus, Settings2, X } from 'lucide-react';
import {
  fileToUploadedSource,
  isGooglePickerConfigured,
  pickFileFromGoogle,
  type GooglePickerMode,
} from '../services/googlePicker';
import { useImmo } from '../store/useImmoStore';
import type { UploadedSourceFile } from '../types/immo';

interface UploadPlusMenuProps {
  onFileSelected: (file: UploadedSourceFile) => void;
  onOpenSettings?: () => void;
  disabled?: boolean;
  buttonLabel?: string;
}

/**
 * Kompakter "+"-Button, der ein elegantes 4-Kachel-Auswahlmenü öffnet:
 * - Auf Android/Mobile: Bottom-Sheet
 * - Auf MacBook/Desktop: Popover
 * 4 Kacheln:
 * 1. 🖼️ Fotos (Google Photos Picker API)
 * 2. 📷 Kamera (accept="image/*" capture="environment")
 * 3. 📎 Dateien (strikt OHNE image/* und OHNE capture für Android Dateimanager!)
 * 4. ☁️ Drive (Google Drive Picker)
 */
export function UploadPlusMenu({
  onFileSelected,
  onOpenSettings,
  disabled = false,
  buttonLabel,
}: UploadPlusMenuProps) {
  const { settings, showToast } = useImmo();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [loadingSource, setLoadingSource] = useState<string | null>(null);
  const [pickerHintMode, setPickerHintMode] = useState<GooglePickerMode | null>(null);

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
    setOpen(false);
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
    setOpen(false);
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
        setOpen(true);
        setPickerHintMode(mode);
      } else {
        showToast(msg, 'red');
      }
    } finally {
      setLoadingSource(null);
    }
  };

  return (
    <div className="relative">
      {/* Versteckte Inputs gemäß Spezifikation */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void handleLocalFiles(e.target.files, 'KAMERA')}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,application/pdf"
        className="hidden"
        onChange={(e) => void handleLocalFiles(e.target.files, 'DATEI')}
      />

      <button
        type="button"
        disabled={disabled || loadingSource !== null}
        onClick={() => {
          setPickerHintMode(null);
          setOpen((v) => !v);
        }}
        title="Beleg, Foto oder Datei hinzufügen"
        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#262E42] bg-[#0E121B] text-xs font-medium text-[#FACC15] transition hover:border-[#EAB308]/70 hover:bg-[#141925] active:scale-[0.97] disabled:opacity-50 ${
          buttonLabel ? 'px-3 py-2' : 'h-10 w-10'
        }`}
      >
        {loadingSource ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
        ) : (
          <Plus className={`h-4 w-4 transition-transform ${open ? 'rotate-45' : ''}`} />
        )}
        {buttonLabel && <span>{buttonLabel}</span>}
      </button>

      {open && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-none"
            onClick={() => setOpen(false)}
          />

          {/* Mobile: Bottom-Sheet | Desktop: Popover */}
          <div className="safe-pb fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-[#262E42] bg-[#141925] p-4 shadow-2xl md:absolute md:inset-x-auto md:bottom-auto md:left-0 md:top-12 md:w-80 md:rounded-2xl md:border">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Quelle wählen</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleGooglePick('PHOTOS')}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#262E42] bg-[#0E121B] p-4 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98]"
              >
                <ImageIcon className="h-5 w-5 text-[#EAB308]" />
                <span>Fotos</span>
                <span className="text-[10px] text-slate-500">Google Fotos</span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#262E42] bg-[#0E121B] p-4 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98]"
              >
                <Camera className="h-5 w-5 text-[#EAB308]" />
                <span>Kamera</span>
                <span className="text-[10px] text-slate-500">Direktfoto</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#262E42] bg-[#0E121B] p-4 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98]"
              >
                <FolderOpen className="h-5 w-5 text-[#EAB308]" />
                <span>Dateien</span>
                <span className="text-[10px] text-slate-500">PDF / CSV / Docs</span>
              </button>

              <button
                type="button"
                onClick={() => void handleGooglePick('DRIVE')}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#262E42] bg-[#0E121B] p-4 text-xs font-medium text-slate-100 transition hover:border-[#EAB308]/60 hover:text-[#FACC15] active:scale-[0.98]"
              >
                <Cloud className="h-5 w-5 text-[#EAB308]" />
                <span>Drive</span>
                <span className="text-[10px] text-slate-500">Google Drive</span>
              </button>
            </div>

            {pickerHintMode && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#EAB308]/40 bg-[#EAB308]/10 p-2.5 text-[11px] text-slate-200">
                <span>Google Picker Keys fehlen noch.</span>
                <div className="flex gap-1.5">
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenSettings();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#EAB308]/50 bg-[#141925] px-2 py-1 text-[10px] text-[#FACC15]"
                    >
                      <Settings2 className="h-3 w-3" /> Keys
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg bg-[#EAB308] px-2 py-1 text-[10px] font-semibold text-[#090B10]"
                  >
                    Lokal
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
