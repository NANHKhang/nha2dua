import { useState, useEffect, useRef } from 'react';
import API from '../api/axios';

/* ============================================================================
   TIỆN ÍCH DÙNG CHUNG
============================================================================ */

// Ảnh dùng cho banner và menu danh mục
const HERO_IMG = 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=1200&q=80';

// Từ mức này trở xuống thì báo "Sắp hết hàng"
const LOW_STOCK = 5;

// Bỏ dấu tiếng Việt để gõ "ghe" vẫn tìm ra "Ghế"
const boDau = (text = '') =>
  String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

const formatPrice = (n) => Number(n).toLocaleString('vi-VN') + ' ₫';

/* ============================================================================
   THÔNG BÁO (THAY CHO alert) — gọi notify('nội dung', 'success' | 'warning' | 'error')
============================================================================ */

const guessType = (message) => {
  if (/thành công|^Đã /.test(message)) return 'success';
  if (/^Vui lòng|hết hàng|chỉ còn/i.test(message)) return 'warning';
  return 'error';
};

function notify(message, type) {
  const text = String(message);
  window.dispatchEvent(
    new CustomEvent('shop-toast', { detail: { message: text, type: type || guessType(text) } })
  );
}

function Toaster() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const onToast = (e) => {
      const id = Date.now() + Math.random();
      const { message, type } = e.detail;

      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);

      // Tin càng dài thì hiện càng lâu
      const ms = Math.min(9000, 3200 + message.length * 35);
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), ms);
    };

    window.addEventListener('shop-toast', onToast);
    return () => window.removeEventListener('shop-toast', onToast);
  }, []);

  const icons = { success: '✓', warning: '!', error: '×', info: 'i' };

  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.type}`}
          role="status"
          onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
        >
          <span className="toast-icon">{icons[t.type] || 'i'}</span>
          <span className="toast-text">{t.message}</span>
        </div>
      ))}
    </div>
  );
}

/* ============================================================================
   ICON NHỎ (SVG)
============================================================================ */

const Icon = ({ children, size = 18 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const IconSearch = () => <Icon><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Icon>;
const IconCart = () => <Icon><path d="M3 4h2l2.2 11h10.6L20 8H6.2" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" /></Icon>;
const IconUser = () => <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6" /></Icon>;
const IconMenu = () => <Icon><path d="M4 7h16M4 12h16M4 17h10" /></Icon>;
const IconArrow = () => <Icon size={16}><path d="M5 12h14m-6-6 6 6-6 6" /></Icon>;
const IconClose = () => <Icon size={16}><path d="m6 6 12 12M18 6 6 18" /></Icon>;

/* ============================================================================
   TRANG NGƯỜI DÙNG
============================================================================ */

export default function UserLayout({ currentUser, onLoginSuccess, onUpdateUser, onLogout }) {
  const [page, setPage] = useState('home');
  const [showMegaMenu, setShowMegaMenu] = useState(false);
  const closeMenuTimer = useRef(null);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('price-asc');

  const [activeRootCatId, setActiveRootCatId] = useState(null);
  const [activeSubCatId, setActiveSubCatId] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [detailQty, setDetailQty] = useState(1);

  const [cart, setCart] = useState(() => {
    const saved = localStorage.getItem('furniture_cart');
    return saved ? JSON.parse(saved) : [];
  });

  useEffect(() => {
    localStorage.setItem('furniture_cart', JSON.stringify(cart));
  }, [cart]);

  // ---------- Tải sản phẩm + danh mục ----------
  const fetchCatalog = () => {
    return Promise.all([API.get('/api/products'), API.get('/api/categories')])
      .then(([pRes, cRes]) => {
        if (pRes.data?.success && Array.isArray(pRes.data.data)) {
          setProducts(pRes.data.data.filter((p) => Number(p.is_active) === 1));
        }
        if (cRes.data?.success && Array.isArray(cRes.data.data)) {
          setCategories(cRes.data.data);
        }
      })
      .catch(() => notify('Không tải được danh sách sản phẩm. Vui lòng thử lại!', 'error'));
  };

  useEffect(() => {
    fetchCatalog();
  }, []);

  // Cập nhật giá + tồn kho mới nhất cho các món đang nằm trong giỏ
  // (giỏ hàng lưu trong trình duyệt nên số lượng kho có thể đã cũ)
  useEffect(() => {
    if (products.length === 0) return;

    setCart((prev) =>
      prev.map((it) => {
        const fresh = products.find((p) => p.id === it.id);
        if (!fresh) return { ...it, stock_quantity: 0 }; // sản phẩm đã bị ẩn / xóa
        return {
          ...it,
          name: fresh.name,
          price: fresh.price,
          thumbnail_url: fresh.thumbnail_url,
          stock_quantity: fresh.stock_quantity
        };
      })
    );
  }, [products]);

  const rootCategories = categories.filter((c) => !c.parent_id);

  const sortProducts = (list) => {
    const arr = [...list];
    if (sortBy === 'price-asc') arr.sort((a, b) => Number(a.price) - Number(b.price));
    else if (sortBy === 'price-desc') arr.sort((a, b) => Number(b.price) - Number(a.price));
    else arr.sort((a, b) => Number(b.id) - Number(a.id));
    return arr;
  };

  // ---------- Tìm kiếm (không phân biệt dấu, tìm cả tên, danh mục, mô tả) ----------
  const searchWords = boDau(searchTerm).split(' ').filter(Boolean);

  const searchResults =
    searchWords.length === 0
      ? []
      : products.filter((p) => {
          const text = boDau(`${p.name} ${p.category_name || ''} ${p.description || ''}`);
          return searchWords.every((w) => text.includes(w));
        });

  const handleSearchChange = (value) => {
    setSearchTerm(value);
    setShowMegaMenu(false);

    if (value.trim()) {
      setPage('search');
      window.scrollTo(0, 0);
    } else if (page === 'search') {
      setPage('home');
    }
  };

  const clearSearch = () => {
    setSearchTerm('');
    if (page === 'search') setPage('home');
  };

  // ---------- Điều hướng ----------
  const goHome = () => {
    setSearchTerm('');
    setShowMegaMenu(false);
    setPage('home');
    window.scrollTo(0, 0);
  };

  const openMenu = () => {
    clearTimeout(closeMenuTimer.current);
    setShowMegaMenu(true);
  };

  // Đóng menu chậm 150ms để lỡ tay rời chuột không bị giật
  const closeMenu = () => {
    clearTimeout(closeMenuTimer.current);
    closeMenuTimer.current = setTimeout(() => setShowMegaMenu(false), 150);
  };

  const openCategoryPage = (rootId, subId = 'all') => {
    setActiveRootCatId(rootId);
    setActiveSubCatId(subId);
    setSearchTerm('');
    setShowMegaMenu(false);
    setPage('category');
    window.scrollTo(0, 0);
  };

  const openProductDetail = (product) => {
    setSelectedProduct(product);
    setDetailQty(1);
    setShowMegaMenu(false);
    setPage('product-detail');
    window.scrollTo(0, 0);
  };

  // ---------- Giỏ hàng ----------
  const addToCart = (product, qty = 1) => {
    const stock = Number(product.stock_quantity);

    if (stock <= 0) {
      return notify(`"${product.name}" đã hết hàng!`, 'error');
    }

    const inCart = cart.find((it) => it.id === product.id)?.quantity || 0;

    if (inCart >= stock) {
      return notify(
        `Bạn đã có ${inCart} "${product.name}" trong giỏ — đã bằng số lượng còn trong kho (${stock}).`,
        'warning'
      );
    }

    const canAdd = Math.min(qty, stock - inCart);

    setCart((prev) => {
      const exist = prev.find((it) => it.id === product.id);
      if (exist) {
        return prev.map((it) => (it.id === product.id ? { ...it, quantity: it.quantity + canAdd } : it));
      }
      return [...prev, { ...product, quantity: canAdd }];
    });

    if (canAdd < qty) {
      notify(`Kho chỉ còn ${stock} sản phẩm nên mới thêm được ${canAdd} "${product.name}".`, 'warning');
    } else {
      notify(`Đã thêm "${product.name}" vào giỏ hàng.`, 'success');
    }
  };

  const removeFromCart = (id) => setCart((prev) => prev.filter((it) => it.id !== id));

  const updateCartQty = (id, delta) => {
    const item = cart.find((it) => it.id === id);
    if (!item) return;

    const next = item.quantity + delta;

    // Tăng quá số lượng trong kho -> báo rõ lý do (trước đây im lặng nên tưởng nút hỏng)
    if (delta > 0 && next > item.stock_quantity) {
      return notify(
        item.stock_quantity <= 0
          ? `"${item.name}" đã hết hàng, vui lòng xóa khỏi giỏ.`
          : `"${item.name}" chỉ còn ${item.stock_quantity} sản phẩm trong kho!`,
        'warning'
      );
    }

    if (next <= 0) return removeFromCart(id);

    setCart((prev) => prev.map((it) => (it.id === id ? { ...it, quantity: next } : it)));
  };

  // Tự bỏ món hết hàng và hạ số lượng về đúng mức còn trong kho
  const fixCart = () => {
    setCart((prev) =>
      prev
        .filter((it) => it.stock_quantity > 0)
        .map((it) => ({ ...it, quantity: Math.min(it.quantity, it.stock_quantity) }))
    );
    notify('Đã điều chỉnh giỏ hàng theo số lượng còn trong kho.', 'success');
  };

  const totalCartCount = cart.reduce((sum, it) => sum + it.quantity, 0);
  const totalCartPrice = cart.reduce((sum, it) => sum + Number(it.price) * it.quantity, 0);
  const cartProblems = cart.filter((it) => it.quantity > it.stock_quantity);

  const goCheckout = () => {
    if (cartProblems.length > 0) {
      return notify('Giỏ hàng có sản phẩm hết hàng hoặc vượt số lượng trong kho. Vui lòng điều chỉnh!', 'warning');
    }
    setPage('checkout');
    window.scrollTo(0, 0);
  };

  // Chi tiết sản phẩm luôn lấy bản mới nhất (tồn kho có thể vừa đổi)
  const detailProduct = selectedProduct
    ? products.find((p) => p.id === selectedProduct.id) || selectedProduct
    : null;

  return (
    <div className="shop">
      <Toaster />

      {/* ================= HEADER ================= */}
      <header className="shop-header" onMouseLeave={closeMenu}>
        <div className="header-main">
          <div className="container header-row">
            <div className="header-left">
              <button className="logo" onClick={goHome}>
                <span className="logo-name">Nhà 2 Đứa</span>
                <span className="logo-tag">Nội thất</span>
              </button>

              <button
                className={`menu-trigger ${showMegaMenu ? 'is-open' : ''}`}
                onMouseEnter={openMenu}
                onClick={openMenu}
              >
                <IconMenu /> Danh mục
              </button>
            </div>

            {/* Thanh tìm kiếm */}
            <div className="search-box">
              <span className="search-icon"><IconSearch /></span>
              <input
                type="text"
                placeholder="Tìm sofa, bàn, ghế, tủ..."
                value={searchTerm}
                onChange={(e) => handleSearchChange(e.target.value)}
                onFocus={() => setShowMegaMenu(false)}
                onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
                className="search-input"
              />
              {searchTerm && (
                <button className="search-clear" onClick={clearSearch} aria-label="Xóa tìm kiếm">
                  <IconClose />
                </button>
              )}
            </div>

            {/* Giỏ hàng & tài khoản */}
            <div className="header-actions">
              <button className="icon-btn" onClick={() => { setPage('cart'); setShowMegaMenu(false); window.scrollTo(0, 0); }}>
                <IconCart />
                <span className="icon-btn-label">Giỏ hàng</span>
                {totalCartCount > 0 && <span className="cart-count">{totalCartCount}</span>}
              </button>

              {currentUser ? (
                <button className="icon-btn" onClick={() => { setPage('profile'); setShowMegaMenu(false); }}>
                  <IconUser />
                  <span className="icon-btn-label">{currentUser.full_name}</span>
                </button>
              ) : (
                <button className="btn btn-primary btn-sm" onClick={() => { setPage('auth'); setShowMegaMenu(false); }}>
                  Đăng nhập
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ================= MEGA MENU DANH MỤC ================= */}
        {showMegaMenu && (
          <>
            <div className="mega-backdrop" onMouseEnter={closeMenu} onClick={() => setShowMegaMenu(false)} />

            <div className="mega-menu-panel" onMouseEnter={openMenu}>
              <div className="container mega-menu-layout">
                <div className="mega-menu-columns">
                  {rootCategories.map((root) => {
                    const children = categories.filter((c) => Number(c.parent_id) === Number(root.id));
                    return (
                      <div key={root.id} className="mega-cat-group">
                        <button className="mega-cat-parent" onClick={() => openCategoryPage(root.id, 'all')}>
                          {root.name}
                        </button>
                        <ul>
                          {children.map((sub) => (
                            <li key={sub.id}>
                              <button className="mega-cat-item" onClick={() => openCategoryPage(root.id, sub.id)}>
                                {sub.name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>

                <div className="mega-promo" style={{ backgroundImage: `linear-gradient(180deg, rgba(43,33,24,0) 35%, rgba(43,33,24,0.82)), url(${HERO_IMG})` }}>
                  <div className="mega-promo-text">
                    <strong>Bộ sưu tập mới</strong>
                    <span>Nội thất đẹp cho không gian sống</span>
                    <button
                      className="promo-link"
                      onClick={() => {
                        setShowMegaMenu(false);
                        setPage('home');
                        setTimeout(() => document.getElementById('product-section')?.scrollIntoView({ behavior: 'smooth' }), 100);
                      }}
                    >
                      Khám phá ngay <IconArrow />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </header>

      {/* ================= NỘI DUNG CÁC TRANG ================= */}
      <main className="shop-main">
        {page === 'home' && (
          <HomeView
            allProducts={products}
            products={sortProducts(products)}
            categories={categories}
            rootCategories={rootCategories}
            sortBy={sortBy}
            setSortBy={setSortBy}
            onSelectRootCategory={(id) => openCategoryPage(id, 'all')}
            onOpenDetail={openProductDetail}
            onAddToCart={addToCart}
          />
        )}

        {page === 'search' && (
          <SearchView
            term={searchTerm}
            results={sortProducts(searchResults)}
            sortBy={sortBy}
            setSortBy={setSortBy}
            onGoHome={goHome}
            onClear={clearSearch}
            onOpenDetail={openProductDetail}
            onAddToCart={addToCart}
          />
        )}

        {page === 'category' && (
          <CategoryView
            categories={categories}
            products={products}
            activeRootCatId={activeRootCatId}
            activeSubCatId={activeSubCatId}
            setActiveSubCatId={setActiveSubCatId}
            sortBy={sortBy}
            setSortBy={setSortBy}
            sortProducts={sortProducts}
            onGoHome={goHome}
            onOpenDetail={openProductDetail}
            onAddToCart={addToCart}
          />
        )}

        {page === 'product-detail' && detailProduct && (
          <ProductDetailView
            product={detailProduct}
            categories={categories}
            qty={detailQty}
            setQty={setDetailQty}
            onGoHome={goHome}
            onGoCategory={openCategoryPage}
            onAddToCart={addToCart}
          />
        )}

        {page === 'cart' && (
          <CartView
            cart={cart}
            totalCartCount={totalCartCount}
            totalCartPrice={totalCartPrice}
            hasProblem={cartProblems.length > 0}
            onUpdateQty={updateCartQty}
            onRemove={removeFromCart}
            onFixCart={fixCart}
            onGoCheckout={goCheckout}
            onContinueShopping={goHome}
          />
        )}

        {page === 'checkout' && (
          <CheckoutView
            currentUser={currentUser}
            cart={cart}
            totalCartPrice={totalCartPrice}
            onOrderSuccess={() => {
              setCart([]);
              fetchCatalog();
              setPage(currentUser ? 'orders' : 'home');
            }}
            onStockError={() => {
              fetchCatalog();
              setPage('cart');
            }}
            onRequireLogin={() => setPage('auth')}
          />
        )}

        {page === 'auth' && (
          <AuthView
            onLoginSuccess={(user) => {
              onLoginSuccess(user);
              setPage('home');
            }}
          />
        )}

        {page === 'orders' && (
          <MyOrdersView
            currentUser={currentUser}
            onRequireLogin={() => setPage('auth')}
            onOrdersChanged={fetchCatalog}
          />
        )}

        {page === 'profile' && (
          <ProfileView
            currentUser={currentUser}
            onUpdateUser={onUpdateUser}
            onGoOrders={() => setPage('orders')}
            onLogout={() => {
              onLogout();
              setPage('home');
            }}
          />
        )}
      </main>

      {/* ================= FOOTER ================= */}
      <footer className="shop-footer">
        <div className="container footer-grid">
          <div>
            <div className="footer-logo">Nhà 2 Đứa</div>
            <p>Nội thất cho không gian sống của bạn.</p>
          </div>

          <div>
            <h4>Danh mục</h4>
            <ul>
              {rootCategories.map((c) => (
                <li key={c.id}><button className="link-btn" onClick={() => openCategoryPage(c.id, 'all')}>{c.name}</button></li>
              ))}
            </ul>
          </div>

          <div>
            <h4>Tài khoản</h4>
            <ul>
              <li><button className="link-btn" onClick={() => setPage('cart')}>Giỏ hàng</button></li>
              <li><button className="link-btn" onClick={() => setPage(currentUser ? 'orders' : 'auth')}>Đơn hàng của tôi</button></li>
              <li><button className="link-btn" onClick={() => setPage(currentUser ? 'profile' : 'auth')}>Thông tin tài khoản</button></li>
            </ul>
          </div>

          <div>
            <h4>Liên hệ</h4>
            <ul>
              <li>180 Cao Lỗ, Phường 4, Quận 8, TP.HCM</li>
              <li>0901 234 567</li>
              <li>contact@nha2dua.vn</li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          © 2026 Nhà 2 Đứa
        </div>
      </footer>
    </div>
  );
}

/* ============================================================================
   1. TRANG CHỦ
============================================================================ */

function HomeView({ allProducts, products, categories, rootCategories, sortBy, setSortBy, onSelectRootCategory, onOpenDetail, onAddToCart }) {
  // Đếm số sản phẩm của 1 danh mục gốc (tính cả danh mục con)
  const countProducts = (root) => {
    const ids = [root.id, ...categories.filter((c) => Number(c.parent_id) === Number(root.id)).map((c) => c.id)].map(Number);
    return allProducts.filter((p) => ids.includes(Number(p.category_id))).length;
  };

  const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  return (
    <div>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-text">
            <span className="eyebrow">Nội thất Nhà 2 Đứa</span>
            <h1 className="hero-title">
              Làm cho <em>mái nhà</em> của bạn ấm hơn mỗi ngày
            </h1>
            <p className="hero-desc">
              Sofa, bàn, ghế, tủ, kệ — chọn theo danh mục, đặt hàng thanh toán khi nhận hoặc chuyển khoản.
            </p>

            <div className="hero-actions">
              <button className="btn btn-primary btn-lg" onClick={() => scrollTo('product-section')}>Xem sản phẩm</button>
              <button className="btn btn-ghost btn-lg" onClick={() => scrollTo('category-section')}>Mua theo danh mục</button>
            </div>

            <ul className="hero-perks">
              <li>Giao hàng tận nơi</li>
              <li>Phí ship tính theo khoảng cách</li>
              <li>COD hoặc chuyển khoản</li>
            </ul>
          </div>

          <div className="hero-visual">
            <div className="hero-photo" style={{ backgroundImage: `url(${HERO_IMG}), linear-gradient(135deg, #dcc7ad, #b98f6a)` }} />
            <div className="hero-card">
              <strong>{allProducts.length} sản phẩm</strong>
              <span>cho phòng khách, phòng ngủ, bếp và văn phòng</span>
            </div>
          </div>
        </div>
      </section>

      <section id="category-section" className="container section">
        <h2 className="section-title">Mua theo danh mục</h2>
        <div className="cat-grid">
          {rootCategories.map((cat) => (
            <button key={cat.id} className="cat-card" onClick={() => onSelectRootCategory(cat.id)}>
              <span className="cat-name">{cat.name}</span>
              <span className="cat-count">{countProducts(cat)} sản phẩm</span>
              <span className="cat-arrow"><IconArrow /></span>
            </button>
          ))}
        </div>
      </section>

      <section id="product-section" className="container section">
        <div className="section-head">
          <h2 className="section-title">Tất cả sản phẩm</h2>
          <SortSelect sortBy={sortBy} setSortBy={setSortBy} />
        </div>

        <ProductGrid products={products} onOpenDetail={onOpenDetail} onAddToCart={onAddToCart} />
      </section>
    </div>
  );
}

function SortSelect({ sortBy, setSortBy }) {
  return (
    <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="form-control sort-select">
      <option value="price-asc">Giá: thấp → cao</option>
      <option value="price-desc">Giá: cao → thấp</option>
      <option value="newest">Mới nhất</option>
    </select>
  );
}

/* ============================================================================
   KẾT QUẢ TÌM KIẾM
============================================================================ */

function SearchView({ term, results, sortBy, setSortBy, onGoHome, onClear, onOpenDetail, onAddToCart }) {
  return (
    <div className="container section">
      <div className="breadcrumb">
        <button className="link-btn" onClick={onGoHome}>Trang chủ</button> / <strong>Tìm kiếm</strong>
      </div>

      <div className="section-head">
        <div>
          <h1 className="page-title">Kết quả cho “{term.trim()}”</h1>
          <p className="muted">{results.length} sản phẩm phù hợp</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-outline btn-sm" onClick={onClear}>Xóa tìm kiếm</button>
          <SortSelect sortBy={sortBy} setSortBy={setSortBy} />
        </div>
      </div>

      <ProductGrid
        products={results}
        onOpenDetail={onOpenDetail}
        onAddToCart={onAddToCart}
        emptyText={`Không tìm thấy sản phẩm nào cho “${term.trim()}”. Thử từ khóa khác như ghế, bàn, sofa...`}
      />
    </div>
  );
}

/* ============================================================================
   LƯỚI SẢN PHẨM
============================================================================ */

function ProductGrid({ products, onOpenDetail, onAddToCart, emptyText = 'Không có sản phẩm nào phù hợp.' }) {
  if (products.length === 0) {
    return <div className="card empty-card">{emptyText}</div>;
  }

  return (
    <div className="product-grid">
      {products.map((p) => {
        const stock = Number(p.stock_quantity);
        const out = stock <= 0;

        return (
          <article key={p.id} className={`product-card ${out ? 'is-out' : ''}`}>
            <div className="product-thumb" onClick={() => onOpenDetail(p)}>
              {p.thumbnail_url ? (
                <img src={p.thumbnail_url} alt={p.name} />
              ) : (
                <span className="thumb-empty">Ảnh sản phẩm</span>
              )}
              {out && <span className="ribbon-out">Hết hàng</span>}
            </div>

            <div className="product-body">
              <div className="product-cat">{p.category_name}</div>
              <h3 className="product-name" onClick={() => onOpenDetail(p)}>{p.name}</h3>
              <div className="product-price">{formatPrice(p.price)}</div>

              <div className="product-actions">
                <button className="btn btn-primary btn-sm" disabled={out} onClick={() => onAddToCart(p, 1)}>
                  {out ? 'Hết hàng' : 'Thêm vào giỏ'}
                </button>
                {!out && (
                  <span className={`stock-text ${stock <= LOW_STOCK ? 'is-low' : ''}`}>
                    {stock <= LOW_STOCK ? `Chỉ còn ${stock}` : `Còn ${stock}`}
                  </span>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ============================================================================
   TRANG DANH MỤC
============================================================================ */

function CategoryView({ categories, products, activeRootCatId, activeSubCatId, setActiveSubCatId, sortBy, setSortBy, sortProducts, onGoHome, onOpenDetail, onAddToCart }) {
  const rootCat = categories.find((c) => Number(c.id) === Number(activeRootCatId));
  const subCategories = categories.filter((c) => Number(c.parent_id) === Number(activeRootCatId));
  const validCatIds = [Number(activeRootCatId), ...subCategories.map((s) => Number(s.id))];

  const filtered = products.filter((p) => {
    if (activeSubCatId === 'all') return validCatIds.includes(Number(p.category_id));
    return Number(p.category_id) === Number(activeSubCatId);
  });

  return (
    <div className="container section">
      <div className="breadcrumb">
        <button className="link-btn" onClick={onGoHome}>Trang chủ</button> / <strong>{rootCat?.name || 'Danh mục'}</strong>
      </div>

      <h1 className="page-title">{rootCat?.name}</h1>

      <div className="section-head">
        <div className="chip-row">
          <button onClick={() => setActiveSubCatId('all')} className={`chip ${activeSubCatId === 'all' ? 'is-active' : ''}`}>
            Tất cả
          </button>
          {subCategories.map((sub) => (
            <button key={sub.id} onClick={() => setActiveSubCatId(sub.id)} className={`chip ${Number(activeSubCatId) === Number(sub.id) ? 'is-active' : ''}`}>
              {sub.name}
            </button>
          ))}
        </div>

        <SortSelect sortBy={sortBy} setSortBy={setSortBy} />
      </div>

      <ProductGrid products={sortProducts(filtered)} onOpenDetail={onOpenDetail} onAddToCart={onAddToCart} />
    </div>
  );
}

/* ============================================================================
   CHI TIẾT SẢN PHẨM
============================================================================ */

function ProductDetailView({ product, categories, qty, setQty, onGoHome, onGoCategory, onAddToCart }) {
  const cat = categories.find((c) => Number(c.id) === Number(product.category_id));
  const parentCat = cat?.parent_id ? categories.find((c) => Number(c.id) === Number(cat.parent_id)) : null;

  const stock = Number(product.stock_quantity);
  const out = stock <= 0;

  const increase = () => {
    if (qty >= stock) return notify(`Kho chỉ còn ${stock} sản phẩm!`, 'warning');
    setQty(qty + 1);
  };

  return (
    <div className="container section">
      <div className="breadcrumb">
        <button className="link-btn" onClick={onGoHome}>Trang chủ</button>
        {parentCat && (<>{' / '}<button className="link-btn" onClick={() => onGoCategory(parentCat.id, 'all')}>{parentCat.name}</button></>)}
        {cat && (<>{' / '}<button className="link-btn" onClick={() => onGoCategory(parentCat ? parentCat.id : cat.id, cat.id)}>{cat.name}</button></>)}
        {' / '}<strong>{product.name}</strong>
      </div>

      <div className="card detail-card">
        <div className="detail-photo">
          {product.thumbnail_url ? <img src={product.thumbnail_url} alt={product.name} /> : <span className="thumb-empty">Ảnh sản phẩm</span>}
          {out && <span className="ribbon-out">Hết hàng</span>}
        </div>

        <div className="detail-info">
          <div className="product-cat">{product.category_name}</div>
          <h1 className="detail-title">{product.name}</h1>
          <div className="detail-price">{formatPrice(product.price)}</div>

          <div style={{ marginBottom: '1.25rem' }}>
            {out && <span className="stock-badge stock-out">Hết hàng</span>}
            {!out && stock <= LOW_STOCK && <span className="stock-badge stock-low">Sắp hết hàng — chỉ còn {stock} sản phẩm</span>}
            {!out && stock > LOW_STOCK && <span className="stock-badge stock-ok">Còn hàng: {stock} sản phẩm</span>}
          </div>

          <p className="detail-desc">{product.description || 'Thiết kế hiện đại, chất liệu bền bỉ, phù hợp mọi không gian nội thất.'}</p>

          {!out && (
            <div className="qty-row">
              <span className="qty-label">Số lượng</span>
              <div className="qty-box">
                <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <span>{qty}</span>
                <button onClick={increase}>+</button>
              </div>
              <span className="muted">Tối đa {stock}</span>
            </div>
          )}

          <button onClick={() => onAddToCart(product, qty)} disabled={out} className="btn btn-primary btn-lg">
            {out ? 'Tạm hết hàng' : 'Thêm vào giỏ'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   GIỎ HÀNG
============================================================================ */

function CartView({ cart, totalCartCount, totalCartPrice, hasProblem, onUpdateQty, onRemove, onFixCart, onGoCheckout, onContinueShopping }) {
  return (
    <div className="container section">
      <h1 className="page-title">Giỏ hàng</h1>

      {cart.length === 0 ? (
        <div className="card empty-card">
          <p style={{ marginBottom: '1rem' }}>Giỏ hàng của bạn hiện đang trống.</p>
          <button onClick={onContinueShopping} className="btn btn-primary">Tiếp tục mua sắm</button>
        </div>
      ) : (
        <div className="cart-layout">
          <div className="card cart-list">
            {cart.map((item) => {
              const out = item.stock_quantity <= 0;
              const over = !out && item.quantity > item.stock_quantity;

              return (
                <div key={item.id} className="cart-item">
                  <div className="cart-item-main">
                    <div className="cart-thumb">
                      {item.thumbnail_url && <img src={item.thumbnail_url} alt="" />}
                    </div>
                    <div>
                      <div className="cart-name">{item.name}</div>
                      <div className="muted">{formatPrice(item.price)}</div>

                      {out && <div className="cart-warn is-error">Sản phẩm đã hết hàng — vui lòng xóa khỏi giỏ.</div>}
                      {over && <div className="cart-warn">Kho chỉ còn {item.stock_quantity} sản phẩm — vui lòng giảm số lượng.</div>}
                      {!out && !over && item.stock_quantity <= LOW_STOCK && (
                        <div className="cart-warn is-soft">Sắp hết hàng, chỉ còn {item.stock_quantity}.</div>
                      )}
                    </div>
                  </div>

                  <div className="qty-box is-round">
                    <button onClick={() => onUpdateQty(item.id, -1)}>−</button>
                    <span>{item.quantity}</span>
                    <button onClick={() => onUpdateQty(item.id, 1)}>+</button>
                  </div>

                  <div className="cart-line-total">{formatPrice(Number(item.price) * item.quantity)}</div>
                  <button className="link-btn" onClick={() => onRemove(item.id)}>Xóa</button>
                </div>
              );
            })}
          </div>

          <div className="card cart-summary">
            <h3>Tóm tắt đơn hàng</h3>
            <div className="summary-row">
              <span>Tạm tính ({totalCartCount} sản phẩm)</span>
              <span>{formatPrice(totalCartPrice)}</span>
            </div>
            <div className="summary-row is-total">
              <span>Tổng cộng</span>
              <span>{formatPrice(totalCartPrice)}</span>
            </div>
            <p className="muted" style={{ fontSize: '0.8rem', marginBottom: '1rem' }}>Phí vận chuyển được tính ở bước đặt hàng.</p>

            {hasProblem && (
              <div className="notice-box">
                Giỏ hàng có sản phẩm hết hàng hoặc vượt số lượng trong kho.
                <button className="btn btn-outline btn-sm" onClick={onFixCart} style={{ marginTop: '0.6rem', width: '100%' }}>
                  Tự điều chỉnh giỏ hàng
                </button>
              </div>
            )}

            <button onClick={onGoCheckout} disabled={hasProblem} className="btn btn-primary btn-lg" style={{ width: '100%' }}>
              Tiến hành đặt hàng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   5. TRANG THANH TOÁN (CHỈ THANH TOÁN KHI NHẬN HÀNG - COD)
============================================================================ */





function CheckoutView({
  currentUser,
  cart,
  totalCartPrice,
  onOrderSuccess,
  onStockError,
  onRequireLogin
}) {
  const [form, setForm] = useState({
    receiver_name: currentUser?.full_name || '',
    receiver_phone: currentUser?.phone || '',
    shipping_address: '',
    note: '',
    payment_method: 'cod'
  });

  const [shippingInfo, setShippingInfo] = useState(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [calculatedAddress, setCalculatedAddress] = useState('');

  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const [selectedLocation, setSelectedLocation] = useState(null);
  const [selectedAddressText, setSelectedAddressText] = useState('');

  // ========================================
  // 1. TÌM KIẾM ĐỊA CHỈ BẰNG GEOAPIFY
  // ========================================

  useEffect(() => {
    const keyword = form.shipping_address.trim();

    // Không tìm kiếm nếu địa chỉ quá ngắn
    if (keyword.length < 3) {
      setSuggestions([]);
      setShowSuggestions(false);
      setLoadingSuggestions(false);
      return;
    }

    // Nếu địa chỉ đã được chọn từ danh sách thì không tìm lại
    if (selectedLocation && selectedAddressText === keyword) {
      return;
    }

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        setLoadingSuggestions(true);

        const res = await API.get(
          `/api/orders/address-suggestions?q=${encodeURIComponent(keyword)}`,
          {
            signal: controller.signal
          }
        );

        if (res.data?.success) {
          setSuggestions(res.data.data || []);
          setShowSuggestions(true);
        } else {
          setSuggestions([]);
          setShowSuggestions(false);
        }
      } catch (error) {
        if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
          console.log('Lỗi tìm kiếm địa chỉ:', error);
          setSuggestions([]);
          setShowSuggestions(false);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSuggestions(false);
        }
      }
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    form.shipping_address,
    selectedLocation,
    selectedAddressText
  ]);

  // ========================================
  // 2. CHỌN ĐỊA CHỈ GỢI Ý
  // ========================================

  const handleSelectAddress = (item) => {
    setForm((prev) => ({
      ...prev,
      shipping_address: item.address
    }));

    setSelectedLocation({
      lat: Number(item.lat),
      lon: Number(item.lon)
    });

    setSelectedAddressText(item.address);
    setSuggestions([]);
    setShowSuggestions(false);
    setShippingInfo(null);
    setCalculatedAddress('');
  };

  // ========================================
  // 3. TÍNH PHÍ GIAO HÀNG
  // ========================================

  const handleCalculateShipping = async () => {
    if (!form.shipping_address.trim()) {
      notify('Vui lòng nhập địa chỉ giao hàng!');
      return;
    }

    if (!selectedLocation) {
      notify('Vui lòng chọn địa chỉ trong danh sách gợi ý!');
      return;
    }

    try {
      setLoadingShipping(true);
      setShippingInfo(null);
      setCalculatedAddress('');

      const res = await API.post('/api/orders/shipping-fee', {
        shipping_address: form.shipping_address.trim(),
        shipping_lat: selectedLocation.lat,
        shipping_lon: selectedLocation.lon
      });

      if (res.data?.success) {
        setShippingInfo({
          distance: res.data.distance,
          shipping_fee: res.data.shipping_fee
        });

        setCalculatedAddress(form.shipping_address.trim());

        notify('Tính phí vận chuyển thành công!');
      } else {
        notify(res.data?.message || 'Không thể tính phí vận chuyển!');
      }
    } catch (error) {
      notify(
        error.response?.data?.message ||
        error.message ||
        'Không thể tính phí vận chuyển!'
      );
    } finally {
      setLoadingShipping(false);
    }
  };

  // ========================================
  // 4. ĐẶT HÀNG
  // ========================================

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!currentUser) {
      notify('Vui lòng đăng nhập trước khi đặt hàng!');
      return onRequireLogin();
    }

    if (!sdtHopLe(form.receiver_phone)) {
      notify('Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.', 'error');
      return;
    }

    if (!selectedLocation) {
      notify('Vui lòng chọn địa chỉ giao hàng từ danh sách gợi ý!');
      return;
    }

    if (
      !shippingInfo ||
      calculatedAddress !== form.shipping_address.trim()
    ) {
      notify('Vui lòng tính phí vận chuyển trước khi đặt hàng!');
      return;
    }

    try {
      const res = await API.post('/api/orders', {
        user_id: currentUser.id,
        ...form,
        receiver_phone: chuanHoaSDT(form.receiver_phone),
        shipping_address: form.shipping_address.trim(),
        shipping_lat: selectedLocation.lat,
        shipping_lon: selectedLocation.lon,
        items: cart
      });

      if (res.data?.success) {
        let message =
          `Đặt hàng thành công!\n\n` +
          `Mã đơn hàng: ${res.data.order_code}\n` +
          `Tiền sản phẩm: ${Number(res.data.subtotal).toLocaleString('vi-VN')}đ\n` +
          `Phí vận chuyển: ${Number(res.data.shipping_fee).toLocaleString('vi-VN')}đ\n` +
          `Tổng thanh toán: ${Number(res.data.total_amount).toLocaleString('vi-VN')}đ`;

        if (form.payment_method === 'bank_transfer') {
          message +=
            `\n\nVui lòng chuyển khoản Techcombank.` +
            `\nSố tài khoản: 1907 2044 3610 10` +
            `\nChủ tài khoản: TRUONG MINH KHANG` +
            `\nNội dung chuyển khoản: ${res.data.order_code}` +
            `\n\nCửa hàng sẽ xác nhận thanh toán sau khi nhận được tiền.`;
        }

        notify(message, 'success');
        onOrderSuccess();
      }
    } catch (error) {
      notify(
        error.response?.data?.message ||
        error.message ||
        'Đặt hàng thất bại!',
        'error'
      );

      // Hết hàng / thiếu hàng -> tải lại kho và quay về giỏ hàng để sửa
      if (error.response?.data?.code === 'STOCK') onStockError();
    }
  };

  const totalPayment =
    totalCartPrice +
    (shippingInfo ? Number(shippingInfo.shipping_fee) : 0);

  // ========================================
  // 5. GIAO DIỆN THANH TOÁN
  // ========================================

  return (
    <div className="container" style={{ marginTop: '2rem' }}>
      <h1 style={{
        fontSize: '1.6rem',
        fontWeight: '800',
        marginBottom: '1.5rem'
      }}>
        Thanh toán
      </h1>

      <form
        onSubmit={handleSubmit}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          gap: '1.5rem',
          alignItems: 'start'
        }}
      >
        {/* ================================== */}
        {/* THÔNG TIN NHẬN HÀNG */}
        {/* ================================== */}

        <div>
          <div className="card">
            <h3 style={{
              fontSize: '1.05rem',
              fontWeight: '700',
              marginBottom: '1.25rem'
            }}>
              Thông tin nhận hàng
            </h3>

            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}>

              {/* Họ tên */}
              <div className="form-group">
                <label className="form-label">
                  Họ tên người nhận *
                </label>

                <input
                  required
                  placeholder="Nhập họ tên"
                  value={form.receiver_name}
                  onChange={(e) => setForm({
                    ...form,
                    receiver_name: e.target.value
                  })}
                  className="form-control"
                />
              </div>

              {/* Số điện thoại */}
              <div className="form-group">
                <label className="form-label">
                  Số điện thoại *
                </label>

                <input
                  required
                  type="tel"
                  inputMode="numeric"
                  maxLength={12}
                  placeholder="Nhập số điện thoại (VD: 0901234567)"
                  value={form.receiver_phone}
                  onChange={(e) => setForm({
                    ...form,
                    receiver_phone: e.target.value.replace(/[^\d+]/g, '')
                  })}
                  className="form-control"
                />
              </div>

              {/* Địa chỉ giao hàng */}
              <div className="form-group">
                <label className="form-label">
                  Địa chỉ giao hàng *
                </label>

                <div style={{ position: 'relative' }}>
                  <input
                    required
                    placeholder="Nhập số nhà, tên đường, phường, quận..."
                    value={form.shipping_address}
                    autoComplete="off"
                    onFocus={() => {
                      if (suggestions.length > 0) {
                        setShowSuggestions(true);
                      }
                    }}
                    onChange={(e) => {
                      setForm({
                        ...form,
                        shipping_address: e.target.value
                      });

                      setSelectedLocation(null);
                      setSelectedAddressText('');
                      setShippingInfo(null);
                      setCalculatedAddress('');
                    }}
                    className="form-control"
                  />

                  {loadingSuggestions && (
                    <div style={{
                      padding: '0.5rem',
                      color: 'var(--muted)',
                      fontSize: '0.82rem'
                    }}>
                      Đang tìm địa chỉ...
                    </div>
                  )}

                  {showSuggestions && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 100,
                      background: '#fff',
                      border: '1px solid var(--line-strong)',
                      borderRadius: '8px',
                      marginTop: '4px',
                      maxHeight: '250px',
                      overflowY: 'auto',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.12)'
                    }}>
                      {!loadingSuggestions && suggestions.length === 0 && (
                        <div style={{
                          padding: '0.8rem',
                          color: 'var(--muted)',
                          fontSize: '0.85rem'
                        }}>
                          Không tìm thấy địa chỉ phù hợp.
                        </div>
                      )}

                      {suggestions.map((item, index) => (
                        <div
                          key={index}
                          onClick={() => handleSelectAddress(item)}
                          style={{
                            padding: '0.85rem',
                            cursor: 'pointer',
                            borderBottom: '1px solid var(--bg-soft)',
                            fontSize: '0.9rem',
                            color: 'var(--ink-2)'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'var(--accent-soft)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = '#fff';
                          }}
                        >
                          <span style={{ marginRight: '0.5rem' }}>
                            &#128205;
                          </span>
                          {item.address}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{
                  fontSize: '0.8rem',
                  color: 'var(--muted)',
                  marginTop: '0.4rem'
                }}>
                  Nhập ít nhất 3 ký tự và chọn địa chỉ trong danh sách gợi ý.
                </div>

                {selectedLocation && (
                  <div style={{
                    fontSize: '0.8rem',
                    color: '#15803d',
                    marginTop: '0.4rem'
                  }}>
                    Đã chọn vị trí giao hàng.
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCalculateShipping}
                  disabled={loadingShipping}
                  className="btn btn-outline"
                  style={{ marginTop: '0.75rem' }}
                >
                  {loadingShipping
                    ? 'Đang tính phí...'
                    : 'Tính phí vận chuyển'}
                </button>

                {shippingInfo && (
                  <div style={{
                    marginTop: '0.75rem',
                    padding: '1rem',
                    background: 'var(--accent-soft)',
                    borderRadius: '8px',
                    color: 'var(--accent-dark)'
                  }}>
                    <div>
                      Khoảng cách:{' '}
                      <strong>{shippingInfo.distance} km</strong>
                    </div>

                    <div style={{ marginTop: '0.4rem' }}>
                      Phí vận chuyển:{' '}
                      <strong>
                        {Number(shippingInfo.shipping_fee).toLocaleString('vi-VN')}đ
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {/* Ghi chú */}
              <div className="form-group">
                <label className="form-label">Ghi chú</label>

                <input
                  placeholder="Ví dụ: Gọi trước khi giao"
                  value={form.note}
                  onChange={(e) => setForm({
                    ...form,
                    note: e.target.value
                  })}
                  className="form-control"
                />
              </div>
            </div>
          </div>

          {/* ================================== */}
          {/* PHƯƠNG THỨC THANH TOÁN */}
          {/* ================================== */}

          <div className="card">
            <h3 style={{
              fontSize: '1.05rem',
              fontWeight: '700',
              marginBottom: '1rem'
            }}>
              Phương thức thanh toán
            </h3>

            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem'
            }}>

              {/* COD */}
              <label style={{
                display: 'flex',
                gap: '0.75rem',
                padding: '1rem',
                border: form.payment_method === 'cod'
                  ? '1px solid var(--accent)'
                  : '1px solid var(--accent-line)',
                borderRadius: '8px',
                cursor: 'pointer',
                background: form.payment_method === 'cod'
                  ? 'var(--accent-soft)'
                  : '#fff'
              }}>
                <input
                  type="radio"
                  name="payment_method"
                  checked={form.payment_method === 'cod'}
                  onChange={() => setForm({
                    ...form,
                    payment_method: 'cod'
                  })}
                />

                <div>
                  <strong>Thanh toán khi nhận hàng (COD)</strong>

                  <div style={{
                    fontSize: '0.82rem',
                    color: 'var(--muted)'
                  }}>
                    Trả tiền khi nhận được hàng.
                  </div>
                </div>
              </label>

              {/* Chuyển khoản */}
              <label style={{
                display: 'flex',
                gap: '0.75rem',
                padding: '1rem',
                border: form.payment_method === 'bank_transfer'
                  ? '1px solid var(--accent)'
                  : '1px solid var(--accent-line)',
                borderRadius: '8px',
                cursor: 'pointer',
                background: form.payment_method === 'bank_transfer'
                  ? 'var(--accent-soft)'
                  : '#fff'
              }}>
                <input
                  type="radio"
                  name="payment_method"
                  checked={form.payment_method === 'bank_transfer'}
                  onChange={() => setForm({
                    ...form,
                    payment_method: 'bank_transfer'
                  })}
                />

                <div>
                  <strong>Chuyển khoản ngân hàng</strong>

                  <div style={{
                    fontSize: '0.82rem',
                    color: 'var(--muted)'
                  }}>
                    Chuyển khoản qua ngân hàng Techcombank.
                  </div>
                </div>
              </label>
            </div>

            {/* ================================== */}
            {/* THÔNG TIN TECHCOMBANK + QR */}
            {/* Chỉ hiện khi chọn chuyển khoản */}
            {/* ================================== */}

            {form.payment_method === 'bank_transfer' && (
              <div style={{
                marginTop: '1rem',
                padding: '1rem',
                background: 'var(--accent-soft)',
                border: '1px solid var(--accent-line)',
                borderRadius: '8px'
              }}>
                <h4 style={{
                  fontSize: '1rem',
                  fontWeight: '700',
                  marginBottom: '1rem',
                  color: 'var(--accent-dark)'
                }}>
                  Thông tin chuyển khoản ngân hàng
                </h4>

                <div style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '1.25rem',
                  alignItems: 'center'
                }}>

                  {/* Thông tin tài khoản */}
                  <div style={{
                    flex: '1',
                    minWidth: '200px'
                  }}>
                    <p style={{ marginBottom: '0.65rem' }}>
                      Ngân hàng:{' '}
                      <strong>Techcombank</strong>
                    </p>

                    <p style={{ marginBottom: '0.65rem' }}>
                      Số tài khoản:
                      <br />

                      <strong style={{
                        fontSize: '1.1rem',
                        color: 'var(--accent)'
                      }}>
                        1907 2044 3610 10
                      </strong>
                    </p>

                    <p style={{ marginBottom: '0.65rem' }}>
                      Tên chủ tài khoản:
                      <br />

                      <strong>TRUONG MINH KHANG</strong>
                    </p>

                    <p style={{
                      fontSize: '0.82rem',
                      color: 'var(--text-2)',
                      marginTop: '1rem',
                      lineHeight: '1.5'
                    }}>
                      Sau khi đặt hàng thành công, vui lòng sử dụng mã đơn hàng
                      làm nội dung chuyển khoản để cửa hàng xác nhận thanh toán.
                    </p>
                  </div>

                  {/* Mã QR */}
                  <div style={{
                    flex: '1',
                    minWidth: '180px',
                    textAlign: 'center'
                  }}>
                    <img
                      src="/images/techcombank-qr.webp"
                      alt="Mã QR chuyển khoản Techcombank"
                      style={{
                        display: 'block',
                        width: '100%',
                        maxWidth: '220px',
                        margin: '0 auto',
                        borderRadius: '8px',
                        background: '#fff',
                        border: '1px solid var(--line)',
                        padding: '5px'
                      }}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />

                    <div style={{
                      fontSize: '0.8rem',
                      color: 'var(--muted)',
                      marginTop: '0.5rem'
                    }}>
                      Quét mã QR bằng ứng dụng ngân hàng
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ================================== */}
        {/* TÓM TẮT ĐƠN HÀNG */}
        {/* ================================== */}

        <div className="card">
          <h3 style={{
            fontSize: '1.05rem',
            fontWeight: '700',
            marginBottom: '1.25rem'
          }}>
            Đơn hàng của bạn
          </h3>

          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            marginBottom: '1rem'
          }}>
            {cart.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  fontSize: '0.9rem'
                }}
              >
                <span style={{ color: 'var(--ink-2)' }}>
                  {item.name} × {item.quantity}
                </span>

                <strong style={{ whiteSpace: 'nowrap' }}>
                  {(Number(item.price) * item.quantity).toLocaleString('vi-VN')}đ
                </strong>
              </div>
            ))}
          </div>

          <div style={{
            borderTop: '1px solid var(--line)',
            paddingTop: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            marginBottom: '1.5rem'
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between'
            }}>
              <span>Tiền sản phẩm</span>

              <strong>
                {totalCartPrice.toLocaleString('vi-VN')}đ
              </strong>
            </div>

            <div style={{
              display: 'flex',
              justifyContent: 'space-between'
            }}>
              <span>Phí vận chuyển</span>

              <strong>
                {shippingInfo
                  ? Number(shippingInfo.shipping_fee).toLocaleString('vi-VN') + 'đ'
                  : 'Chưa tính'}
              </strong>
            </div>

            {shippingInfo && (
              <div style={{
                fontSize: '0.82rem',
                color: 'var(--muted)'
              }}>
                Khoảng cách: {shippingInfo.distance} km
              </div>
            )}

            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              borderTop: '1px solid var(--line)',
              paddingTop: '1rem',
              fontWeight: '800',
              fontSize: '1.1rem'
            }}>
              <span>Tổng thanh toán</span>

              <span style={{ color: 'var(--accent)' }}>
                {totalPayment.toLocaleString('vi-VN')}đ
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={
              !shippingInfo ||
              calculatedAddress !== form.shipping_address.trim()
            }
            className="btn btn-primary"
            style={{
              width: '100%',
              padding: '0.75rem',
              opacity: !shippingInfo ? 0.6 : 1
            }}
          >
            Đặt hàng
          </button>

          {!shippingInfo && (
            <p style={{
              fontSize: '0.8rem',
              color: 'var(--muted)',
              marginTop: '0.75rem',
              textAlign: 'center'
            }}>
              Vui lòng chọn địa chỉ và tính phí vận chuyển trước khi đặt hàng.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}






function AuthView({ onLoginSuccess }) {
  const [mode, setMode] = useState('login');

  const [loginForm, setLoginForm] = useState({
    email: '',
    password: ''
  });

  const [regForm, setRegForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: ''
  });

  const [loading, setLoading] = useState(false);
  const googleButtonRef = useRef(null);
  const googleInitialized = useRef(false);

  // Xử lý đăng nhập bằng Google
  const handleGoogleLogin = async (response) => {
    try {
      setLoading(true);

      const res = await API.post('/api/auth/google', {
        credential: response.credential
      });

      if (res.data?.success) {
        notify('Đăng nhập Google thành công!');
        onLoginSuccess(res.data.user);
      } else {
        notify(res.data?.message || 'Đăng nhập Google thất bại!');
      }
    } catch (err) {
      console.error('GOOGLE LOGIN ERROR:', err);
      notify(
        err.response?.data?.message ||
        'Không thể đăng nhập bằng Google!'
      );
    } finally {
      setLoading(false);
    }
  };

  // Tải Google Identity Services và hiển thị nút
  
  useEffect(() => {
    if (mode !== 'login') return;

    const initializeGoogle = () => {
      if (
        !window.google ||
        !googleButtonRef.current ||
        googleInitialized.current
      ) {
        return;
      }

      const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

      if (!clientId) {
        console.error('Chưa cấu hình VITE_GOOGLE_CLIENT_ID');
        return;
      }

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleLogin
      });

      googleInitialized.current = true;

      googleButtonRef.current.innerHTML = '';

      window.google.accounts.id.renderButton(
        googleButtonRef.current,
        {
          theme: 'outline',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          width: 350
        }
      );
    };

    const scriptId = 'google-identity-services';
    let script = document.getElementById(scriptId);

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initializeGoogle;
      document.head.appendChild(script);
    } else if (window.google) {
      initializeGoogle();
    } else {
      script.addEventListener('load', initializeGoogle);
    }

    return () => {
      if (script) {
        script.removeEventListener('load', initializeGoogle);
      }
    };
  }, [mode]);

  // =========================
  // ĐĂNG NHẬP
  // =========================
  const handleLogin = async (e) => {
    e.preventDefault();

    try {
      setLoading(true);

      const res = await API.post('/api/auth/login', loginForm);

      if (res.data?.success) {
        notify('Đăng nhập thành công!');
        onLoginSuccess(res.data.user);
      } else {
        notify(res.data?.message || 'Đăng nhập thất bại!');
      }
    } catch (err) {
      notify(err.response?.data?.message || 'Đăng nhập thất bại!');
    } finally {
      setLoading(false);
    }
  };

  // =========================
  // ĐĂNG KÝ TRỰC TIẾP
  // =========================
  const handleRegister = async (e) => {
    e.preventDefault();

    if (!regForm.full_name.trim() || !regForm.email.trim() || !regForm.password) {
      notify('Vui lòng nhập đầy đủ họ tên, email và mật khẩu!');
      return;
    }

    if (regForm.phone.trim() && !sdtHopLe(regForm.phone)) {
      notify('Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.');
      return;
    }

    if (regForm.password.length < 8) {
      notify('Mật khẩu phải có ít nhất 8 ký tự!');
      return;
    }

    try {
      setLoading(true);

      const res = await API.post('/api/auth/register', {
        full_name: regForm.full_name.trim(),
        email: regForm.email.trim().toLowerCase(),
        phone: chuanHoaSDT(regForm.phone),
        password: regForm.password
      });

      if (res.data?.success) {
        notify('Đăng ký tài khoản thành công!');

        // Tự động đăng nhập sau khi đăng ký
        onLoginSuccess(res.data.user);
      } else {
        notify(res.data?.message || 'Đăng ký thất bại!');
      }
    } catch (err) {
      notify(err.response?.data?.message || 'Đăng ký thất bại!');
    } finally {
      setLoading(false);
    }
  };

  // =========================
  // CHUYỂN QUA LẠI ĐĂNG NHẬP / ĐĂNG KÝ
  // =========================
  const switchMode = (nextMode) => {
    setMode(nextMode);
  };

  const inputStyle = {
    width: '100%',
    padding: '0.8rem',
    border: '1px solid #d1d5db',
    borderRadius: '7px',
    fontSize: '0.95rem',
    boxSizing: 'border-box'
  };

  const primaryButton = {
    width: '100%',
    padding: '0.85rem',
    background: 'var(--accent)',
    color: '#fff',
    border: 'none',
    borderRadius: '7px',
    fontWeight: '700',
    cursor: 'pointer',
    fontSize: '0.95rem'
  };

  return (
    <div className="container" style={{
      maxWidth: '480px',
      margin: '3rem auto',
      padding: '0 1rem'
    }}>
      <div className="card" style={{
        padding: '2rem',
        borderRadius: '12px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.06)'
      }}>

        <div style={{ textAlign: 'center', marginBottom: '1.8rem' }}>
          <h1 style={{
            fontSize: '1.7rem',
            fontWeight: '800',
            color: 'var(--accent)',
            marginBottom: '0.5rem'
          }}>
            Nhà 2 Đứa
          </h1>

          <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
            Nội thất cho không gian sống của bạn
          </p>
        </div>

        {/* ================= ĐĂNG NHẬP ================= */}
        {mode === 'login' && (
          <>
            <h2 style={{
              fontSize: '1.35rem',
              fontWeight: '700',
              marginBottom: '1.5rem',
              textAlign: 'center'
            }}>
              Đăng nhập
            </h2>

            <form onSubmit={handleLogin} style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}>
              <div>
                <label className="form-label">Email *</label>

                <input
                  required
                  type="email"
                  placeholder="Nhập email của bạn"
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({
                    ...loginForm,
                    email: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="form-label">Mật khẩu *</label>

                <input
                  required
                  type="password"
                  placeholder="Nhập mật khẩu"
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({
                    ...loginForm,
                    password: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  ...primaryButton,
                  opacity: loading ? 0.6 : 1
                }}
              >
                {loading ? 'Đang đăng nhập...' : 'ĐĂNG NHẬP'}
              </button>
            </form>
            <div style={{
              marginTop: '1.2rem',
              textAlign: 'center'
            }}>
              <p style={{
                color: 'var(--muted)',
                fontSize: '0.9rem',
                marginBottom: '0.8rem'
              }}>
                Hoặc đăng nhập bằng
              </p>

              <div
                ref={googleButtonRef}
                style={{
                  display: 'flex',
                  justifyContent: 'center'
                }}
              />
            </div>
            <p style={{
              textAlign: 'center',
              marginTop: '1.5rem',
              color: 'var(--muted)'
            }}>
              Chưa có tài khoản?{' '}

              <span
                onClick={() => switchMode('register')}
                style={{
                  color: 'var(--accent)',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Đăng ký ngay
              </span>
            </p>
          </>
        )}

        {/* ================= ĐĂNG KÝ ================= */}
        {mode === 'register' && (
          <>
            <h2 style={{
              fontSize: '1.35rem',
              fontWeight: '700',
              marginBottom: '0.5rem',
              textAlign: 'center'
            }}>
              Tạo tài khoản
            </h2>

            <p style={{
              textAlign: 'center',
              color: 'var(--muted)',
              fontSize: '0.88rem',
              marginBottom: '1.5rem'
            }}>
              Nhập thông tin để đăng ký thành viên Nhà 2 Đứa
            </p>

            <form onSubmit={handleRegister} style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}>
              <div>
                <label className="form-label">Họ và tên *</label>

                <input
                  required
                  placeholder="Nhập họ và tên"
                  value={regForm.full_name}
                  onChange={(e) => setRegForm({
                    ...regForm,
                    full_name: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="form-label">Email *</label>

                <input
                  required
                  type="email"
                  placeholder="Nhập email của bạn"
                  value={regForm.email}
                  onChange={(e) => setRegForm({
                    ...regForm,
                    email: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="form-label">Số điện thoại</label>

                <input
                  type="tel"
                  placeholder="Không bắt buộc"
                  value={regForm.phone}
                  onChange={(e) => setRegForm({
                    ...regForm,
                    phone: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <div>
                <label className="form-label">Mật khẩu *</label>

                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Ít nhất 8 ký tự"
                  value={regForm.password}
                  onChange={(e) => setRegForm({
                    ...regForm,
                    password: e.target.value
                  })}
                  style={inputStyle}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  ...primaryButton,
                  opacity: loading ? 0.6 : 1
                }}
              >
                {loading ? 'Đang tạo tài khoản...' : 'ĐĂNG KÝ'}
              </button>
            </form>

            <p style={{
              textAlign: 'center',
              marginTop: '1.5rem',
              color: 'var(--muted)'
            }}>
              Đã có tài khoản?{' '}

              <span
                onClick={() => switchMode('login')}
                style={{
                  color: 'var(--accent)',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Đăng nhập
              </span>
            </p>
          </>
        )}

      </div>
    </div>
  );
}

/* ============================================================================
   7. ĐƠN HÀNG CỦA TÔI (CHỈ HIỂN THỊ ĐÚNG ĐƠN CỦA USER ĐANG ĐĂNG NHẬP)
============================================================================ */

function MyOrdersView({ currentUser, onRequireLogin, onOrdersChanged }) {
  const [orders, setOrders] = useState([]);
  const [filterStatus, setFilterStatus] = useState('all');

  const [confirmId, setConfirmId] = useState(null); // đơn đang hỏi "chắc chắn hủy?"
  const [busyId, setBusyId] = useState(null);           // đơn đang gửi yêu cầu hủy

  const loadOrders = () => {
    if (!currentUser) return;

    API.get(`/api/orders?user_id=${currentUser.id}`).then((res) => {
      if (res.data?.success && Array.isArray(res.data.data)) {
        const myOrders = res.data.data.filter(
          (o) => Number(o.user_id) === Number(currentUser.id)
        );
        setOrders(myOrders);
      }
    });
  };

  useEffect(() => {
    loadOrders();
  }, [currentUser]);

  const handleCancel = async (order) => {
    try {
      setBusyId(order.id);

      const res = await API.put(`/api/orders/${order.id}/cancel`, {
        user_id: currentUser.id
      });

      notify(res.data?.message || 'Đã hủy đơn hàng!', 'success');
      setConfirmId(null);
      onOrdersChanged(); // kho đã được trả lại nên tải lại sản phẩm
    } catch (error) {
      notify(error.response?.data?.message || 'Hủy đơn hàng thất bại!', 'error');
    } finally {
      setBusyId(null);
      loadOrders(); // trạng thái đơn có thể đã đổi (vd: shop vừa xác nhận)
    }
  };

  if (!currentUser) {
    return (
      <div className="container" style={{ marginTop: '3rem', textAlign: 'center' }}>
        <p style={{ marginBottom: '1rem' }}>
          Vui lòng đăng nhập để xem lịch sử đơn hàng.
        </p>
        <button onClick={onRequireLogin} className="btn btn-primary">
          Đăng nhập ngay
        </button>
      </div>
    );
  }

  const tabs = [
    { id: 'all', label: 'Tất cả' },
    { id: 'pending', label: 'Chờ xác nhận' },
    { id: 'confirmed', label: 'Đã xác nhận' },
    { id: 'shipping', label: 'Đang giao' },
    { id: 'completed', label: 'Hoàn thành' },
    { id: 'cancelled', label: 'Đã hủy' }
  ];

  const statusLabels = {
    pending: { text: 'Chờ xác nhận', cls: 'badge-warning' },
    confirmed: { text: 'Đã xác nhận', cls: 'badge-info' },
    shipping: { text: 'Đang giao', cls: 'badge-info' },
    completed: { text: 'Hoàn thành', cls: 'badge-success' },
    cancelled: { text: 'Đã hủy', cls: 'badge-danger' }
  };

  const filtered =
    filterStatus === 'all'
      ? orders
      : orders.filter((o) => o.status === filterStatus);

  return (
    <div className="container" style={{ marginTop: '2rem', maxWidth: '960px' }}>
      <h1 style={{ fontSize: '1.6rem', fontWeight: '800', marginBottom: '1.25rem' }}>
        Đơn hàng của tôi
      </h1>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setFilterStatus(t.id)}
            className={`btn btn-sm ${filterStatus === t.id ? 'btn-primary' : 'btn-outline'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: '3rem' }}>
          Không có đơn hàng nào ở trạng thái này.
        </div>
      ) : (
        filtered.map((o) => {
          const st = statusLabels[o.status] || {
            text: o.status,
            cls: 'badge-gray'
          };

          return (
            <div key={o.id} className="card">

              {/* Thông tin mã đơn hàng và trạng thái */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid var(--bg-soft)',
                paddingBottom: '0.85rem',
                marginBottom: '1rem'
              }}>
                <div>
                  <strong style={{ fontSize: '1rem' }}>{o.order_code}</strong>
                  <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                    Đặt ngày {new Date(o.created_at).toLocaleDateString('vi-VN')}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <span className={`badge ${st.cls}`}>
                    {st.text}
                  </span>

                  <span className={`badge ${o.payment_status === 'paid' ? 'badge-info' : 'badge-gray'}`}>
                    {o.payment_status === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'}
                  </span>
                </div>
              </div>

              {/* Thông tin chuyển khoản ngân hàng */}
              {o.payment_method === 'bank_transfer' && o.payment_status !== 'paid' && (
                <div style={{
                  padding: '1rem',
                  marginBottom: '1rem',
                  background: 'var(--accent-soft)',
                  border: '1px solid var(--accent-line)',
                  borderRadius: '8px'
                }}>
                  <strong>Thông tin chuyển khoản Techcombank</strong>

                  <p style={{ marginTop: '0.5rem' }}>
                    Số tài khoản: <strong>1907 2044 3610 10</strong>
                  </p>

                  <p>
                    Chủ tài khoản: <strong>TRUONG MINH KHANG</strong>
                  </p>

                  <p>
                    Số tiền: <strong>{Number(o.total_amount).toLocaleString('vi-VN')} ₫</strong>
                  </p>

                  <p>
                    Nội dung chuyển khoản: <strong>{o.order_code}</strong>
                  </p>

                  <p style={{
                    color: 'var(--accent)',
                    fontSize: '0.85rem',
                    marginTop: '0.5rem'
                  }}>
                    Vui lòng chuyển khoản đúng số tiền và ghi chính xác mã đơn hàng để cửa hàng xác nhận thanh toán.
                  </p>
                </div>
              )}

              {/* Danh sách sản phẩm trong đơn hàng */}
              {(o.items || []).map((it) => (
                <div
                  key={it.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '0.5rem 0',
                    borderBottom: '1px solid var(--bg)'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: '600', fontSize: '0.92rem' }}>
                      {it.product_name}
                    </div>

                    <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                      Số lượng: {it.quantity}
                    </div>
                  </div>

                  <div style={{ fontWeight: '600' }}>
                    {(Number(it.unit_price) * it.quantity).toLocaleString('vi-VN')} ₫
                  </div>
                </div>
              ))}

              {/* Thông tin người nhận và tổng tiền */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                marginTop: '1rem',
                paddingTop: '0.75rem',
                borderTop: '1px solid var(--line)',
                fontSize: '0.85rem',
                color: 'var(--text-2)'
              }}>
                <div>
                  <div>
                    Người nhận: <strong>{o.receiver_name}</strong> &bull; {o.receiver_phone}
                  </div>

                  <div>Địa chỉ: {o.shipping_address}</div>

                  {o.note && <div>Ghi chú: {o.note}</div>}
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.8rem' }}>Tổng tiền</div>

                  <div style={{
                    fontSize: '1.15rem',
                    fontWeight: '800',
                    color: 'var(--accent)'
                  }}>
                    {Number(o.total_amount).toLocaleString('vi-VN')} ₫
                  </div>
                </div>
              </div>

              {/* Hủy đơn: chỉ cho khi đơn còn "Chờ xác nhận" và chưa thanh toán */}
              {o.status === 'pending' && o.payment_status !== 'paid' && (
                <div className="order-cancel">
                  {confirmId === o.id ? (
                    <>
                      <span>Bạn chắc chắn muốn hủy đơn <strong>{o.order_code}</strong>?</span>
                      <button className="btn btn-danger" disabled={busyId === o.id} onClick={() => handleCancel(o)}>
                        {busyId === o.id ? 'Đang hủy...' : 'Đồng ý hủy'}
                      </button>
                      <button className="btn btn-outline btn-sm" onClick={() => setConfirmId(null)}>Giữ lại</button>
                    </>
                  ) : (
                    <button className="btn btn-outline btn-sm" onClick={() => setConfirmId(o.id)}>Hủy đơn hàng</button>
                  )}
                </div>
              )}

              {(o.status === 'confirmed' || o.status === 'shipping') && (
                <div className="order-hint">
                  Đơn đã được cửa hàng xác nhận nên không thể tự hủy. Cần hỗ trợ vui lòng gọi 0901 234 567.
                </div>
              )}

            </div>
          );
        })
      )}
    </div>
  );
}


// [RÀNG BUỘC SĐT] SĐT Việt Nam: 10 số, bắt đầu 03/05/07/08/09 (hoặc +84)
function chuanHoaSDT(phone) {
  return String(phone || '').replace(/[\s.\-()]/g, '');
}
function sdtHopLe(phone) {
  return /^(0|\+84)(3|5|7|8|9)\d{8}$/.test(chuanHoaSDT(phone));
}

function ProfileView({ currentUser, onUpdateUser, onGoOrders, onLogout }) {
  const [fullName, setFullName] = useState(currentUser?.full_name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');

  const handleSave = async (e) => {
    e.preventDefault();
    if (phone.trim() && !sdtHopLe(phone)) {
      notify('Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.', 'error');
      return;
    }
    try {
      const res = await API.put(`/api/auth/profile/${currentUser.id}`, { full_name: fullName, phone: chuanHoaSDT(phone) });
      if (res.data?.success) { onUpdateUser({ full_name: fullName, phone }); notify('Đã lưu thay đổi hồ sơ!'); }
    } catch (err) { notify(err.response?.data?.message || err.message); }
  };

  return (
    <div className="container" style={{ marginTop: '2rem', maxWidth: '960px' }}>
      <h1 style={{ fontSize: '1.6rem', fontWeight: '800', marginBottom: '1.5rem' }}>Thông tin tài khoản</h1>
      <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '1.5rem', alignItems: 'start' }}>
        <div className="card" style={{ padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', paddingBottom: '1rem', borderBottom: '1px solid var(--bg-soft)', marginBottom: '1rem' }}>
            <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#dbeafe', color: 'var(--accent)', fontWeight: '800', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {(currentUser?.full_name || 'U').charAt(0).toUpperCase()}
            </div>
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontWeight: '700', fontSize: '0.92rem' }}>{currentUser?.full_name}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)', textOverflow: 'ellipsis', overflow: 'hidden' }}>{currentUser?.email}</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <button className="btn btn-sm" style={{ justifyContent: 'flex-start', background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: '600' }}>&#128100; Thông tin tài khoản</button>
            <button onClick={onGoOrders} className="btn btn-sm" style={{ justifyContent: 'flex-start', background: 'transparent', color: 'var(--ink-2)' }}>&#128230; Đơn hàng của tôi</button>
            <button onClick={onLogout} className="btn btn-sm" style={{ justifyContent: 'flex-start', background: 'transparent', color: '#dc2626' }}>&#10162; Đăng xuất</button>
          </div>
        </div>

        <div className="card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: '700', marginBottom: '1.25rem' }}>Hồ sơ của bạn</h3>
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '480px' }}>
            <div className="form-group"><label className="form-label">Họ tên *</label><input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="form-control" /></div>
            <div className="form-group"><label className="form-label">Email đăng nhập</label><input disabled value={currentUser?.email || ''} className="form-control" /><span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Email dùng để đăng nhập nên không thể thay đổi.</span></div>
            <div className="form-group"><label className="form-label">Số điện thoại</label><input value={phone} onChange={(e) => setPhone(e.target.value)} className="form-control" /></div>
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button type="submit" className="btn btn-primary">Lưu thay đổi</button>
              <button type="button" onClick={() => { setFullName(currentUser?.full_name || ''); setPhone(currentUser?.phone || ''); }} className="btn btn-outline">Hủy</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}