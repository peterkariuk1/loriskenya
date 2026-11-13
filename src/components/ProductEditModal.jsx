import { useEffect, useState } from "react";
import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import axios from "axios";
import { db } from "../../firebase/firebaseConfig";
import { getImageFileName } from "../seo/seoData.js";
import { buildProductVector, VECTOR_VERSION } from "../utils/productVector.js";
import { PRODUCT_FORM_CATEGORIES, PRODUCT_FORM_GENDERS } from "../data/productCategories.js";
import {
  countDescriptionWords,
  DESCRIPTION_WORD_LIMIT,
  trimDescriptionToLimit,
} from "../utils/description.js";

// Same image upload endpoint as the add-product form.
const BACKEND_URL = "https://loriskenya-backend.onrender.com/api";

const uploadProductImage = async (file, productName) => {
  const body = new FormData();
  body.append("image", file, getImageFileName(productName, file));
  body.append("category", "products");
  const response = await axios.post(`${BACKEND_URL}/storage/upload`, body, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  if (!response.data?.success) throw new Error(response.data?.message || "Failed to upload image");
  return response.data.data;
};

const toForm = (product) => ({
  name: product.name || "",
  category: product.category || "",
  gender: product.gender || "unisex",
  price: product.price === undefined || product.price === null ? "" : String(product.price),
  quantities: Array.isArray(product.quantities) ? product.quantities.join(" ") : String(product.quantities || ""),
  inStock: product.inStock !== false,
  isBestSeller: Boolean(product.isBestSeller),
  description: product.description || "",
});

const validate = (form) => {
  const errors = {};
  if (!form.name.trim()) errors.name = "Name is required.";
  if (!/^\d+$/.test(form.price.trim())) errors.price = "Price must be a whole number of shillings (0 or more).";
  if (!form.category) errors.category = "Choose a category.";
  if (countDescriptionWords(form.description) > DESCRIPTION_WORD_LIMIT) {
    errors.description = `Description must be ${DESCRIPTION_WORD_LIMIT} words or fewer.`;
  }
  return errors;
};

const ProductEditModal = ({ product, onClose, onSaved }) => {
  const [form, setForm] = useState(() => toForm(product));
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!imageFile) return undefined;
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  // Keep legacy values selectable so opening the form never silently changes them.
  const categoryOptions = PRODUCT_FORM_CATEGORIES.includes(product.category) || !product.category
    ? PRODUCT_FORM_CATEGORIES
    : [product.category, ...PRODUCT_FORM_CATEGORIES];
  const genderOptions = PRODUCT_FORM_GENDERS.some((option) => option.value === product.gender) || !product.gender
    ? PRODUCT_FORM_GENDERS
    : [{ value: product.gender, label: product.gender }, ...PRODUCT_FORM_GENDERS];

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target;
    const nextValue = type === "checkbox"
      ? checked
      : name === "description" && countDescriptionWords(value) > DESCRIPTION_WORD_LIMIT
        ? trimDescriptionToLimit(value)
        : value;
    setForm((current) => ({ ...current, [name]: nextValue }));
  };

  const handleClose = () => {
    if (!saving) onClose();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    setSaveError("");
    try {
      const updates = {
        name: form.name.trim(),
        category: form.category,
        gender: form.gender,
        price: Number(form.price.trim()),
        quantities: form.quantities.split(/\s+/).filter(Boolean),
        inStock: form.inStock,
        isBestSeller: form.isBestSeller,
        description: form.description,
      };
      if (imageFile) {
        const uploaded = await uploadProductImage(imageFile, form.name);
        updates.image = uploaded.fileUrl;
        updates.fileName = uploaded.fileName;
      }
      // The ranking vector is built from name, description, category, gender, price and sizes,
      // so rebuild it; if that fails, clear vecVersion so the stale vector is ignored.
      try {
        updates.vec = buildProductVector({ ...product, ...updates });
        updates.vecVersion = VECTOR_VERSION;
        updates.vecUpdatedAt = serverTimestamp();
      } catch (vectorError) {
        console.warn("Product vector could not be computed during edit.", vectorError);
        updates.vecVersion = null;
      }
      await updateDoc(doc(db, "products", product.id), updates);
      onSaved({ ...product, ...updates, vecUpdatedAt: new Date() });
    } catch (error) {
      console.error("Error updating product:", error);
      setSaveError(`Could not save changes (${error.code || error.message || "unknown error"}). Nothing was changed.`);
      setSaving(false);
    }
  };

  const descriptionWords = countDescriptionWords(form.description);

  return (
    <div className="update-modal-backdrop" onClick={handleClose}>
      <div
        className="product-edit-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-edit-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="update-modal-header">
          <img src={imagePreview || product.image} alt="" />
          <div>
            <h3 id="product-edit-title">Edit product</h3>
            <p>{product.name}</p>
          </div>
          <button type="button" className="update-modal-close" onClick={handleClose} aria-label="Close edit product" disabled={saving}>×</button>
        </div>

        <form className="product-edit-form" onSubmit={handleSubmit} noValidate>
          <label className="span-2">Name
            <input name="name" value={form.name} onChange={handleChange} aria-invalid={Boolean(errors.name)} required />
            {errors.name && <span className="product-edit-error">{errors.name}</span>}
          </label>

          <label>Category
            <select name="category" value={form.category} onChange={handleChange} aria-invalid={Boolean(errors.category)}>
              <option value="" disabled>Select a category</option>
              {categoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
            {errors.category && <span className="product-edit-error">{errors.category}</span>}
          </label>

          <label>Gender
            <select name="gender" value={form.gender} onChange={handleChange}>
              {genderOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>

          <label>Price (KSh)
            <input name="price" type="number" inputMode="numeric" min="0" step="1" value={form.price} onChange={handleChange} aria-invalid={Boolean(errors.price)} />
            {errors.price && <span className="product-edit-error">{errors.price}</span>}
          </label>

          <label>Sizes
            <input name="quantities" value={form.quantities} onChange={handleChange} placeholder="e.g. 50ml 100ml" />
            <small>Separate sizes with spaces.</small>
          </label>

          <label className="product-edit-check">
            <input type="checkbox" name="inStock" checked={form.inStock} onChange={handleChange} />
            In stock
          </label>

          <label className="product-edit-check">
            <input type="checkbox" name="isBestSeller" checked={form.isBestSeller} onChange={handleChange} />
            Best seller
          </label>

          <label className="span-2">Description
            <textarea name="description" rows="4" value={form.description} onChange={handleChange} aria-invalid={Boolean(errors.description)} />
            <small>{descriptionWords}/{DESCRIPTION_WORD_LIMIT} words</small>
            {errors.description && <span className="product-edit-error">{errors.description}</span>}
          </label>

          <label className="span-2">Replace image (optional)
            <input type="file" accept="image/*" onChange={(event) => setImageFile(event.target.files?.[0] || null)} />
          </label>

          <p className="span-2 product-edit-note">Stock quantity is changed with Add stock (click the row) so the stock history stays complete.</p>

          {saveError && <p className="span-2 update-stock-error" role="alert">{saveError}</p>}

          <div className="span-2 update-modal-actions product-edit-actions">
            <button type="button" className="update-cancel-btn" onClick={handleClose} disabled={saving}>Cancel</button>
            <button type="submit" className="update-action-btn update-save-btn" disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProductEditModal;
