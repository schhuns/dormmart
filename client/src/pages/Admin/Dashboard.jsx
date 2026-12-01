import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import api from "../../services/api";
import { formatVND } from "../../utils/formatters";
import {
  CheckCircle,
  XCircle,
  Trash2,
  Eye,
  EyeOff,
  Search,
  ShieldAlert,
  UserCheck,
  UserX,
  Package,
  Sliders,
} from "lucide-react";

const STATUS_FILTERS = ["ALL", "Pending", "Available", "Hidden", "Rejected", "Sold"];

const AdminDashboard = () => {
  const [activeTab, setActiveTab] = useState("overview");
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [products, setProducts] = useState([]);
  const [reports, setReports] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  // Listings tab filters
  const [productStatusFilter, setProductStatusFilter] = useState("ALL");
  const [productSearch, setProductSearch] = useState("");
  const [selectedSellerId, setSelectedSellerId] = useState("");
  const [requireApproval, setRequireApproval] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);

  useEffect(() => {
    fetchData();
  }, [activeTab, productStatusFilter, selectedSellerId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === "overview") {
        const res = await api.get("/admin/stats");
        setStats(res.data);
        setRequireApproval(Boolean(res.data?.requireListingApproval));
      } else if (activeTab === "users") {
        const res = await api.get("/admin/users");
        setUsers(res.data || []);
      } else if (activeTab === "products") {
        const params = new URLSearchParams();
        if (productStatusFilter !== "ALL") params.set("status", productStatusFilter);
        if (selectedSellerId) params.set("sellerId", selectedSellerId);
        if (productSearch.trim()) params.set("search", productSearch.trim());

        const [prodRes, settingsRes] = await Promise.all([
          api.get(`/admin/products?${params.toString()}`),
          api.get("/admin/settings"),
        ]);
        setProducts(prodRes.data || []);
        setRequireApproval(Boolean(settingsRes.data?.requireListingApproval));
      } else if (activeTab === "reports") {
        const res = await api.get("/admin/reports");
        setReports(res.data || []);
      } else if (activeTab === "logs") {
        const res = await api.get("/admin/logs");
        setLogs(res.data || []);
      }
    } catch (err) {
      console.error("Admin data fetch error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRequireApproval = async () => {
    const nextValue = !requireApproval;
    setSavingSetting(true);
    try {
      const res = await api.patch("/admin/settings", {
        requireListingApproval: nextValue,
      });
      setRequireApproval(Boolean(res.data.requireListingApproval));
      if (stats) {
        setStats((prev) => ({ ...prev, requireListingApproval: Boolean(res.data.requireListingApproval) }));
      }
    } catch (err) {
      alert("Failed to update moderation setting.");
    } finally {
      setSavingSetting(false);
    }
  };

  const handleToggleUserStatus = async (userId, currentStatus) => {
    const newStatus = currentStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    if (!window.confirm(`Are you sure you want to set this user to ${newStatus}?`)) return;

    try {
      await api.patch(`/admin/users/${userId}/status`, { status: newStatus });
      setUsers((prev) =>
        prev.map((u) => (u._id === userId ? { ...u, accountStatus: newStatus } : u))
      );
      setProducts((prev) =>
        prev.map((p) =>
          p.sellerId?._id === userId
            ? { ...p, sellerId: { ...p.sellerId, accountStatus: newStatus } }
            : p
        )
      );
    } catch (err) {
      alert("Failed to update user status.");
    }
  };

  const handleModerateProduct = async (productId, payload) => {
    try {
      if (payload.action === "DELETE") {
        if (!window.confirm("Permanently delete this listing?")) return;
        await api.patch(`/admin/products/${productId}/moderate`, payload);
        setProducts((prev) => prev.filter((p) => p._id !== productId));
        return;
      }

      let note = "";
      if (payload.status === "Rejected" || payload.status === "Hidden") {
        const input = window.prompt(
          `Optional note for seller (${payload.status}):`,
          ""
        );
        if (input === null) return; // cancelled
        note = input;
      }

      const res = await api.patch(`/admin/products/${productId}/moderate`, {
        ...payload,
        moderationNote: note,
      });

      setProducts((prev) =>
        prev.map((p) =>
          p._id === productId
            ? {
                ...p,
                status: res.data.product.status,
                moderationNote: res.data.product.moderationNote,
              }
            : p
        )
      );
    } catch (err) {
      alert("Failed to moderate listing.");
    }
  };

  const handleUpdateReport = async (reportId, newStatus) => {
    try {
      await api.patch(`/admin/reports/${reportId}`, { status: newStatus });
      setReports((prev) =>
        prev.map((r) => (r._id === reportId ? { ...r, status: newStatus } : r))
      );
    } catch (err) {
      alert("Failed to update report status.");
    }
  };

  const handleViewUserListings = (userId) => {
    setSelectedSellerId(userId);
    setProductStatusFilter("ALL");
    setActiveTab("products");
  };

  const statusBadgeClass = (st) => {
    switch (st) {
      case "Available":
        return "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800";
      case "Pending":
        return "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800";
      case "Rejected":
        return "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800";
      case "Hidden":
        return "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700";
      case "Reserved":
        return "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800";
      default:
        return "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700";
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
            Administration Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Control every user account, approve or hide published products, review reports, and inspect audit logs
          </p>
        </div>

        {/* Global Pre-Approval Toggle */}
        <div className="flex items-center gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-2.5 rounded-2xl shadow-sm">
          <Sliders className="w-4 h-4 text-brand-blue dark:text-brand-light flex-shrink-0" />
          <div className="text-xs">
            <span className="font-bold text-slate-900 dark:text-white block">
              Require Approval Before Publish
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {requireApproval ? "New listings wait in Pending" : "New listings go live immediately"}
            </span>
          </div>
          <button
            type="button"
            disabled={savingSetting}
            onClick={handleToggleRequireApproval}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
              requireApproval ? "bg-brand-blue" : "bg-slate-300 dark:bg-slate-700"
            }`}
            aria-pressed={requireApproval}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                requireApproval ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 overflow-x-auto no-scrollbar">
        {[
          { id: "overview", label: "Overview Metrics" },
          {
            id: "products",
            label: "Listings & Moderation",
            badge: stats?.pendingListings > 0 ? stats.pendingListings : null,
          },
          { id: "users", label: "User Management" },
          {
            id: "reports",
            label: "Report Queue",
            badge: stats?.pendingReports > 0 ? stats.pendingReports : null,
          },
          { id: "logs", label: "Audit Logs" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              if (tab.id !== "products") setSelectedSellerId("");
              setActiveTab(tab.id);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
              activeTab === tab.id
                ? "bg-brand-navy dark:bg-brand-blue text-white shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge && (
              <span className="bg-amber-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-extrabold">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-3">
          <div className="w-8 h-8 border-3 border-brand-blue border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading admin data...</p>
        </div>
      ) : activeTab === "overview" && stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-4">
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Total Users</span>
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 block">{stats.totalUsers}</span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Total Listings</span>
            <span className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 block">{stats.totalListings}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setProductStatusFilter("Pending");
              setActiveTab("products");
            }}
            className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 shadow-sm text-left hover:border-amber-400 transition-colors"
          >
            <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold uppercase block">Pending Review</span>
            <span className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 block">{stats.pendingListings || 0}</span>
          </button>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Available</span>
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 block">{stats.availableListings}</span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Sold Items</span>
            <span className="text-2xl font-extrabold text-slate-700 dark:text-slate-300 mt-1 block">{stats.soldListings}</span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Pending Reports</span>
            <span className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-1 block">{stats.pendingReports}</span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <span className="text-xs text-slate-400 font-semibold uppercase block">Suspended</span>
            <span className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 block">{stats.suspendedUsers}</span>
          </div>
        </div>
      ) : activeTab === "products" ? (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  onClick={() => setProductStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    productStatusFilter === st
                      ? "bg-brand-blue text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  {st === "ALL" ? "All Listings" : st}
                </button>
              ))}
              {selectedSellerId && (
                <button
                  onClick={() => setSelectedSellerId("")}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 whitespace-nowrap"
                >
                  Clear Seller Filter ✕
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchData();
              }}
              className="relative flex items-center w-full md:w-72"
            >
              <Search className="w-4 h-4 text-slate-400 absolute left-3" />
              <input
                type="text"
                placeholder="Search title, seller name, email..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-base sm:text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:border-brand-blue"
              />
            </form>
          </div>

          {/* Products List */}
          {products.length > 0 ? (
            <div className="space-y-3">
              {products.map((p) => (
                <div
                  key={p._id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <img
                      src={p.images?.[0] || "/uploads/placeholder.jpg"}
                      alt={p.title}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-100 dark:border-slate-800 flex-shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/products/${p._id}`}
                          className="font-bold text-sm text-slate-900 dark:text-white hover:text-brand-blue dark:hover:text-brand-light truncate max-w-xs"
                        >
                          {p.title}
                        </Link>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${statusBadgeClass(
                            p.status
                          )}`}
                        >
                          {p.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {formatVND(p.price)}
                        </span>
                        <span>•</span>
                        <span>{p.categoryId?.name || "General"}</span>
                        <span>•</span>
                        <span>{new Date(p.createdAt).toLocaleDateString()}</span>
                      </div>

                      {p.sellerId && (
                        <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5">
                          <span className="text-slate-500 dark:text-slate-400">Seller:</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {p.sellerId.fullName}
                          </span>
                          <span className="text-slate-400">({p.sellerId.email})</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              p.sellerId.accountStatus === "ACTIVE"
                                ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {p.sellerId.accountStatus}
                          </span>
                        </div>
                      )}

                      {p.moderationNote && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          Note: {p.moderationNote}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Admin Controls on Listing & Seller */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
                    {p.status !== "Available" && (
                      <button
                        onClick={() => handleModerateProduct(p._id, { status: "Available" })}
                        className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    )}

                    {p.status !== "Hidden" && (
                      <button
                        onClick={() => handleModerateProduct(p._id, { status: "Hidden" })}
                        className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Hide</span>
                      </button>
                    )}

                    {p.status !== "Rejected" && (
                      <button
                        onClick={() => handleModerateProduct(p._id, { status: "Rejected" })}
                        className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    )}

                    {p.sellerId && (
                      <button
                        onClick={() =>
                          handleToggleUserStatus(p.sellerId._id, p.sellerId.accountStatus)
                        }
                        className={`inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors ${
                          p.sellerId.accountStatus === "ACTIVE"
                            ? "bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                            : "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100"
                        }`}
                        title="Control seller account"
                      >
                        {p.sellerId.accountStatus === "ACTIVE" ? (
                          <>
                            <UserX className="w-3.5 h-3.5" />
                            <span>Suspend User</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Reactivate User</span>
                          </>
                        )}
                      </button>
                    )}

                    <Link
                      to={`/products/${p._id}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-brand-blue hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="View product"
                    >
                      <Eye className="w-4 h-4" />
                    </Link>

                    <button
                      onClick={() => handleModerateProduct(p._id, { action: "DELETE" })}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Delete listing permanently"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center">
              <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No listings match the current filter.
              </p>
            </div>
          )}
        </div>
      ) : activeTab === "users" ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 uppercase">
              <tr>
                <th className="p-4">User</th>
                <th className="p-4">Email</th>
                <th className="p-4">Role</th>
                <th className="p-4">Listings</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u._id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                  <td className="p-4 font-semibold text-slate-900 dark:text-white flex items-center gap-3">
                    {u.profileImage ? (
                      <img
                        src={u.profileImage}
                        alt=""
                        className="w-7 h-7 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-600 dark:text-slate-200">
                        {u.fullName?.charAt(0) || "U"}
                      </div>
                    )}
                    <span>{u.fullName}</span>
                  </td>
                  <td className="p-4 text-slate-600 dark:text-slate-300">{u.email}</td>
                  <td className="p-4 font-medium text-slate-700 dark:text-slate-300">{u.role}</td>
                  <td className="p-4">
                    <button
                      onClick={() => handleViewUserListings(u._id)}
                      className="text-brand-blue dark:text-brand-light font-bold hover:underline"
                    >
                      {u.listingCount ?? 0} listings
                    </button>
                  </td>
                  <td className="p-4">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold ${
                        u.accountStatus === "ACTIVE"
                          ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                          : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {u.accountStatus}
                    </span>
                  </td>
                  <td className="p-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      onClick={() => handleViewUserListings(u._id)}
                      className="text-xs font-semibold px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      View Products
                    </button>
                    <button
                      onClick={() => handleToggleUserStatus(u._id, u.accountStatus)}
                      className={`text-xs font-semibold px-3 py-1 rounded-lg ${
                        u.accountStatus === "ACTIVE"
                          ? "bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                          : "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100"
                      }`}
                    >
                      {u.accountStatus === "ACTIVE" ? "Suspend" : "Reactivate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : activeTab === "reports" ? (
        <div className="space-y-4">
          {reports.length > 0 ? (
            reports.map((r) => (
              <div
                key={r._id}
                className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
              >
                <div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                    {r.reason}
                  </span>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-2">
                    {r.description || "No additional description"}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Reported on {new Date(r.createdAt).toLocaleDateString()} • Status: {r.status}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleUpdateReport(r._id, "Resolved")}
                    className="text-xs font-semibold bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700"
                  >
                    Resolve
                  </button>
                  <button
                    onClick={() => handleUpdateReport(r._id, "Rejected")}
                    className="text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-3 py-1.5 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-700"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))
          ) : (
            <p className="text-center text-sm text-slate-500 dark:text-slate-400 py-12">
              No reports in queue.
            </p>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {logs.map((log) => (
            <div key={log._id} className="p-4 flex items-center justify-between gap-4">
              <div>
                <span className="font-bold text-slate-900 dark:text-white">{log.action}</span>
                <span className="text-slate-500 dark:text-slate-400 ml-2">{log.details}</span>
              </div>
              <span className="text-slate-400 whitespace-nowrap">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
