import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiJson, uploadCover } from "../api.js";
import { bookStatusOptions } from "../bookStatus.js";
import { useLocale } from "../i18n/LocaleContext.jsx";
import SelectMenu from "./SelectMenu.jsx";
import SuggestInput from "./SuggestInput.jsx";

export default function BookForm({ onCreated, onDirtyChange }) {
  const { t } = useLocale();
  const coverInputRef = useRef(null);
  const [author, setAuthor] = useState("");
  const [title, setTitle] = useState("");
  const [series, setSeries] = useState("");
  const [number, setNumber] = useState("");
  const [wordsTotal, setWordsTotal] = useState("");
  const [pagesTotal, setPagesTotal] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("planned");
  const [cover, setCover] = useState(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!cover) {
      setCoverPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(cover);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  function clearCover() {
    setCover(null);
    if (coverInputRef.current) coverInputRef.current.value = "";
  }

  const dirty = useMemo(
    () =>
      Boolean(
        author.trim() ||
          title.trim() ||
          series.trim() ||
          number.trim() ||
          wordsTotal.trim() ||
          pagesTotal.trim() ||
          description.trim() ||
          cover ||
          status !== "planned"
      ),
    [author, title, series, number, wordsTotal, pagesTotal, description, cover, status]
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const book = await apiJson("POST", "/api/books", {
        author,
        title,
        series: series.trim() || null,
        number: number.trim() ? Number(number) : null,
        words_total: Number(wordsTotal || 0),
        pages_total: pagesTotal.trim() ? Number(pagesTotal) : null,
        description: description || null,
        status
      });
      let finalBook = book;
      if (cover) finalBook = await uploadCover(book.id, cover);
      setAuthor("");
      setTitle("");
      setSeries("");
      setNumber("");
      setWordsTotal("");
      setPagesTotal("");
      setDescription("");
      setStatus("planned");
      setCover(null);
      if (coverInputRef.current) coverInputRef.current.value = "";
      onCreated?.(finalBook);
    } catch {
      setError(t("library.createError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <div className="formRow">
        <label className="label">{t("common.author")}</label>
        <SuggestInput field="author" value={author} onChange={setAuthor} required />
      </div>
      <div className="formRow">
        <label className="label">{t("common.title")}</label>
        <SuggestInput field="title" value={title} onChange={setTitle} required />
      </div>
      <div className="grid2">
        <div className="formRow">
          <label className="label">{t("common.series")}</label>
          <SuggestInput
            field="series"
            value={series}
            onChange={setSeries}
            placeholder={t("common.optional")}
          />
        </div>
        <div className="formRow">
          <label className="label">{t("common.number")}</label>
          <input
            className="input"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            inputMode="numeric"
            placeholder={t("common.optional")}
          />
        </div>
      </div>
      <div className="grid2">
        <div className="formRow">
          <label className="label">{t("library.wordsTotal")}</label>
          <input
            className="input"
            value={wordsTotal}
            onChange={(e) => setWordsTotal(e.target.value)}
            inputMode="numeric"
            placeholder="100000"
          />
        </div>
        <div className="formRow">
          <label className="label">{t("library.pagesTotal")}</label>
          <input
            className="input"
            value={pagesTotal}
            onChange={(e) => setPagesTotal(e.target.value)}
            inputMode="numeric"
            placeholder="400"
          />
        </div>
      </div>
      <div className="formRow">
        <label className="label">{t("common.status")}</label>
        <SelectMenu value={status} onChange={setStatus} options={bookStatusOptions(t)} />
      </div>
      <div className="bookFormDescRow">
        <input
          ref={coverInputRef}
          className="fileInputHidden"
          type="file"
          accept="image/*"
          onChange={(e) => setCover(e.target.files?.[0] || null)}
        />
        <div className="bookFormCoverWrap">
          <button
            type="button"
            className="bookFormCoverPreview"
            disabled={busy}
            onClick={() => coverInputRef.current?.click()}
            aria-label={cover ? t("library.changeCover") : t("library.uploadCover")}
          >
            {coverPreviewUrl ? (
              <img src={coverPreviewUrl} alt="" className="bookFormCoverImage" />
            ) : (
              <span className="bookFormCoverStub">—</span>
            )}
          </button>
          {coverPreviewUrl ? (
            <button
              type="button"
              className="bookFormCoverClear"
              disabled={busy}
              onClick={clearCover}
              aria-label={t("library.removeCover")}
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="formRow bookFormDescField">
          <label className="label">{t("common.shortDescription")}</label>
          <textarea
            className="textarea bookFormDescTextarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>
      <div className="row bookFormActions">
        <button
          type="button"
          className="btn bookFormCoverBtn"
          disabled={busy}
          onClick={() => coverInputRef.current?.click()}
        >
          <span className="bookFormCoverBtnInner">
            <span className="bookFormCoverBtnSizer" aria-hidden="true">
              {t("library.uploadCover")}
            </span>
            <span className="bookFormCoverBtnSizer" aria-hidden="true">
              {t("library.changeCover")}
            </span>
            <span>
              {cover ? t("library.changeCover") : t("library.uploadCover")}
            </span>
          </span>
        </button>
        <button className="btn" disabled={busy}>
          {busy ? t("common.saving") : t("library.addBook")}
        </button>
      </div>
      {error ? <div className="error">{error}</div> : null}
    </form>
  );
}
