import { useRef, useState } from 'react';
import { FolderOpen, Trash2, X } from 'lucide-react';
import { usePersonalData, type SavedNetwork } from '../core/personalData';
import type { Filter, Network } from '../core/types';

export function NetworkShelf({
  network,
  filter,
  onOpen,
  onNotify,
}: {
  network: Network;
  filter: Filter;
  onOpen: (map: SavedNetwork) => void;
  onNotify: (message: string) => void;
}) {
  const [maps, write] = usePersonalData('maps', [], onNotify);
  const [name, setName] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="map-button"
        aria-label="我的词网"
        title="保存或打开词网"
        onClick={() => {
          setName(network.root.slice(5));
          setPending('');
          setError('');
          dialog.current?.showModal();
        }}
      >
        <FolderOpen size={16} />
        我的词网
      </button>
      <dialog ref={dialog} aria-label="我的词网" className="settings-dialog map-dialog">
        <div className="modal-heading">
          <h2>我的词网</h2>
          <button
            className="icon-button"
            aria-label="关闭我的词网"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <p>保存当前 {network.words.length} 个词、固定位置和词库范围。</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const title = name.trim();
            if (!title) return;
            if (maps.some((m) => m.name === title)) {
              setError('名称已使用，请换一个名称。');
              return;
            }
            if (write((rows) => [{ name: title, network, filter }, ...rows])) {
              setName('');
              setError('');
              setPending('');
            } else setError('未能保存，请检查剩余空间或换一个名称。');
          }}
        >
          <input
            aria-label="词网名称"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            maxLength={64}
            placeholder="词网名称"
          />
          <button className="primary-button" disabled={!name.trim()}>
            保存词网
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        {!maps.length && <p>还没有保存的词网。</p>}
        {maps.map((row) => (
          <div key={row.name} className="map-row">
            <button
              className="text-button"
              aria-label={'打开词网 ' + row.name}
              onClick={() => {
                dialog.current?.close();
                onOpen(row);
              }}
            >
              {row.name}
              <small>{row.network.words.length} 词</small>
            </button>
            {pending === row.name ? (
              <>
                <button className="text-button" onClick={() => setPending('')}>
                  取消
                </button>
                <button
                  className="text-button danger"
                  onClick={() => {
                    if (write((rows) => rows.filter((r) => r.name !== row.name))) setPending('');
                    else setError('删除失败，请重试。');
                  }}
                >
                  确认删除
                </button>
              </>
            ) : (
              <button
                className="icon-button"
                aria-label={'删除词网 ' + row.name}
                onClick={() => setPending(row.name)}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        ))}
      </dialog>
    </>
  );
}
