import { MAX_PHOTOS } from './photos';
import type { usePhotoPicker } from './usePhotoPicker';

export function PhotoPicker({ photos, add, remove, retry }: ReturnType<typeof usePhotoPicker>) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[12.5px] text-muted">
        Photos (optional, up to {MAX_PHOTOS})
      </legend>
      <ul className="grid grid-cols-4 gap-1.5">
        {photos.map((p, i) => (
          <li key={p.key} className="relative aspect-square">
            <img src={p.preview} alt={`Photo ${i + 1}`} className={`size-full rounded-xl bg-chip object-cover ${p.state === 'ready' ? '' : 'opacity-50'}`} />
            {p.state === 'uploading' && (
              <span role="status" className="absolute inset-x-1 bottom-1 rounded-full bg-panel-solid px-1 text-center text-[11px] font-semibold">
                Adding…
              </span>
            )}
            {p.state === 'failed' && (
              <button type="button" onClick={() => retry(p)} aria-label={`Try photo ${i + 1} again`} className="absolute inset-0 flex items-end rounded-xl border-2 border-accent p-1">
                <span className="w-full rounded-full bg-accent text-center text-[11px] font-semibold text-on-accent">Try again</span>
              </button>
            )}
            {i === 0 && p.state === 'ready' && (
              <span className="absolute bottom-1 left-1 rounded-full bg-panel-solid px-1.5 text-[11px] font-semibold">Cover</span>
            )}
            <button
              type="button"
              onClick={() => remove(p.key)}
              aria-label={`Remove photo ${i + 1}`}
              className="absolute -top-1 -right-1 grid size-8 place-items-center"
            >
              <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-line bg-panel-solid text-[12px] font-bold">
                ✕
              </span>
            </button>
          </li>
        ))}
        {photos.length < MAX_PHOTOS && (
          <li className="aspect-square">
            <label className="grid size-full cursor-pointer place-items-center rounded-xl border border-dashed border-line bg-chip text-center text-[12.5px] font-semibold focus-within:outline-2 focus-within:outline-accent">
              <span>+ Add{photos.length === 0 && <span className="block">photos</span>}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                aria-label="Add photos"
                className="sr-only text-base"
                onChange={(e) => {
                  add([...(e.target.files ?? [])]);
                  e.target.value = '';
                }}
              />
            </label>
          </li>
        )}
      </ul>
      <p className="text-[11.5px] text-muted">Everyone can see them. Leave out faces, house numbers and licence plates.</p>
    </fieldset>
  );
}
