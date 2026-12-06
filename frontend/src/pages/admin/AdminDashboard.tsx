/// <reference types="vite/client" />
import { useEffect, useState, useRef, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProductStore } from '../../store/productStore';
import { useCategoryStore } from '../../store/categoryStore';
import { useDeliveryZoneStore } from '../../store/deliveryZoneStore';
import { 
    Trash2, 
    Edit, 
    Save, 
    X, 
    Upload, 
    LogOut, 
    CheckCircle2, 
    TrendingUp, 
    User,
    LayoutGrid,
    Loader2,
    MapPin
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { type Cut, type Category, type DeliveryZone } from '../../types';
import { db, auth } from '../../lib/firebase';
import { getApiBaseUrl } from '../../lib/api';
import { uploadImageToStorage } from '../../utils/uploadImage';
import { 
    collection, 
    onSnapshot, 
    query, 
    orderBy, 
    doc, 
    updateDoc, 
    deleteDoc,
    limit 
} from 'firebase/firestore';

export function AdminDashboard() {
    const navigate = useNavigate();
    const { products, updateProduct, addProduct, deleteProduct, fetchProducts } = useProductStore();
    const { categories, addCategory, updateCategory, deleteCategory, fetchCategories } = useCategoryStore();
    const { 
        zones, 
        fetchZones: fetchDeliveryZones, 
        addZone, 
        updateZone, 
        toggleZone, 
        deleteZone 
    } = useDeliveryZoneStore();
    
    const [editingProduct, setEditingProduct] = useState<Cut | null>(null);
    const [isAddingProduct, setIsAddingProduct] = useState(false);

    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [isAddingCategory, setIsAddingCategory] = useState(false);
    const [assigningOrder, setAssigningOrder] = useState<any>(null);
    const [driverEmail, setDriverEmail] = useState('');
    const [driverName, setDriverName] = useState('');
    const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);

    // Zone States
    const [isAddingZone, setIsAddingZone] = useState(false);
    const [editingZone, setEditingZone] = useState<DeliveryZone | null>(null);

    const [zoneName, setZoneName] = useState('');
    const [zoneCity, setZoneCity] = useState('Kayamkulam');
    const [zonePincodes, setZonePincodes] = useState('');
    const [zoneFee, setZoneFee] = useState<number>(0);
    const [zoneNote, setZoneNote] = useState('');

    const [editZoneName, setEditZoneName] = useState('');
    const [editZoneCity, setEditZoneCity] = useState('');
    const [editZonePincodes, setEditZonePincodes] = useState('');
    const [editZoneFee, setEditZoneFee] = useState<number>(0);
    const [editZoneNote, setEditZoneNote] = useState('');
    const [editZoneActive, setEditZoneActive] = useState(true);

    useEffect(() => {
        const driversCol = collection(db, 'drivers');
        const q = query(driversCol, orderBy('name', 'asc'));
        
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const list = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
            setAvailableDrivers(list);
        });

        return () => unsubscribe();
    }, []);

    // Form states for adding category
    const [catName, setCatName] = useState('');
    const [catDesc, setCatDesc] = useState('');
    const [catImage, setCatImage] = useState('');
    const [uploadingField, setUploadingField] = useState<string | null>(null);

    const handleImageFileChange = async (
        file: File,
        folder: 'products' | 'categories',
        id: string,
        setUrl: (url: string) => void,
        fieldKey: string
    ) => {
        setUploadingField(fieldKey);
        try {
            const downloadUrl = await uploadImageToStorage(file, folder, id);
            setUrl(downloadUrl);
        } catch (err: any) {
            console.error('Image upload failed:', err);
            alert(err.message || 'Image upload failed. Please check file type (JPG/PNG/WebP, max 5MB) and ensure you are logged in as admin.');
        } finally {
            setUploadingField(null);
        }
    };

    const handlePasteImageOrUrl = (
        e: React.ClipboardEvent<any>,
        folder: 'products' | 'categories',
        id: string,
        setUrl: (url: string) => void,
        fieldKey: string
    ) => {
        // 1. Check for image files in clipboardData.items
        const items = e.clipboardData?.items;
        if (items) {
            for (let i = 0; i < items.length; i++) {
                if (items[i].type.startsWith('image/')) {
                    const file = items[i].getAsFile();
                    if (file) {
                        e.preventDefault();
                        e.stopPropagation();
                        handleImageFileChange(file, folder, id, setUrl, fieldKey);
                        return;
                    }
                }
            }
        }

        // 2. Check for image files in clipboardData.files
        const files = e.clipboardData?.files;
        if (files && files.length > 0 && files[0].type.startsWith('image/')) {
            e.preventDefault();
            e.stopPropagation();
            handleImageFileChange(files[0], folder, id, setUrl, fieldKey);
            return;
        }

        // 3. Check for HTML containing <img src="...">
        const html = e.clipboardData?.getData('text/html');
        if (html) {
            const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
            if (match && match[1]) {
                e.preventDefault();
                e.stopPropagation();
                setUrl(match[1]);
                return;
            }
        }

        // 4. Check for text URL or text string
        let text = e.clipboardData?.getData('text')?.trim() || '';
        text = text.replace(/^["']|["']$/g, '').trim();
        if (text) {
            e.preventDefault();
            e.stopPropagation();
            setUrl(text);
        }
    };

    // Form states for editing
    const [editName, setEditName] = useState('');
    const [editCategory, setEditCategory] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editPrice, setEditPrice] = useState<number>(0);
    const [editImage, setEditImage] = useState<string>('');
    const [editSecondaryImage, setEditSecondaryImage] = useState<string>('');
    const [isSavingProduct, setIsSavingProduct] = useState(false);

    // Form states for editing category
    const [editCatName, setEditCatName] = useState('');
    const [editCatDesc, setEditCatDesc] = useState('');
    const [editCatImage, setEditCatImage] = useState('');

    // Form states for adding product
    const [newName, setNewName] = useState('');
    const [newPrice, setNewPrice] = useState<number>(0);
    const [newCategory, setNewCategory] = useState('');
    const [newDescription, setNewDescription] = useState('');
    const [newImage, setNewImage] = useState('');
    const [newSecondaryImage, setNewSecondaryImage] = useState('');

    const [activeTab, setActiveTab] = useState<'products' | 'orders' | 'categories' | 'locations'>('products');
    const [orders, setOrders] = useState<any[]>([]);

    // Notification Sound
    const audioRef = useRef<HTMLAudioElement | null>(null);

    const isInitialLoad = useRef(true);

    useEffect(() => {
        // Initialize Audio
        audioRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
        audioRef.current.volume = 1.0;

        // Firestore Real-time listener for ALL orders (Admin view)
        const ordersCol = collection(db, 'orders');
        const q = query(ordersCol, orderBy('createdAt', 'desc'), limit(50));

        const unsubscribe = onSnapshot(q, (snapshot) => {
            const orderList = snapshot.docs.map(d => ({
                _id: d.id,
                ...d.data()
            })) as any[];

            if (isInitialLoad.current) {
                setOrders(orderList);
                isInitialLoad.current = false;
                return;
            }

            // Play sound for NEW orders only
            let hasNewOrder = false;
            snapshot.docChanges().forEach((change) => {
                if (change.type === 'added') {
                    hasNewOrder = true;
                }
            });

            if (hasNewOrder) {
                audioRef.current?.play().catch(() => {
                    // Browser requires user interaction before autoplaying audio
                });
            }

            setOrders(orderList);
        });

        return () => {
            unsubscribe();
        };
    }, []);

    useEffect(() => {
        if (activeTab === 'products' || activeTab === 'categories') {
            fetchCategories();
            fetchProducts();
        } else if (activeTab === 'locations') {
            fetchDeliveryZones();
        }
    }, [activeTab, fetchCategories, fetchProducts, fetchDeliveryZones]);

    useEffect(() => {
        if (categories.length > 0 && !newCategory) {
            setNewCategory(categories[0].id);
        }
    }, [categories, newCategory]);

    const handleLogout = async () => {
        try {
            await auth.signOut();
        } catch (error) {
            console.error('Error during admin sign out:', error);
        }
        navigate('/admin');
    };

    const handleUpdateStatus = async (orderId: string, newStatus: string) => {
        try {
            const orderRef = doc(db, 'orders', orderId);
            await updateDoc(orderRef, {
                status: newStatus,
                updatedAt: new Date().toISOString()
            });
        } catch (error) {
            console.error('Failed to update status in Firestore:', error);
        }
    };

    const handleDeleteOrder = async (orderId: string) => {
        if (!window.confirm("Are you sure you want to delete this order?")) return;

        try {
            const orderRef = doc(db, 'orders', orderId);
            await deleteDoc(orderRef);
        } catch (error) {
            console.error('Failed to delete order from Firestore:', error);
        }
    };

    const handleAssignDriver = async () => {
        if (!assigningOrder || !driverEmail) {
            alert('Please select a driver or enter valid details');
            return;
        }

        // Final Security Check: Ensure driver is ONLINE if they are in our fleet
        const fleetMember = availableDrivers.find(d => d.email === driverEmail.trim().toLowerCase());
        if (fleetMember && fleetMember.status !== 'online') {
            alert(`⛔ Assignment Blocked: ${fleetMember.name} is currently OFF-DUTY. Please wait for them to go online or pick another pilot.`);
            return;
        }

        try {
            const orderId = assigningOrder.id || assigningOrder._id;
            const orderRef = doc(db, 'orders', orderId);
            await updateDoc(orderRef, {
                assignedTo: driverEmail.trim().toLowerCase(),
                driverName: driverName.trim(),
                status: 'Confirmed',
                updatedAt: new Date().toISOString()
            });
            
            setAssigningOrder(null);
            setDriverName('');
            setDriverEmail('');
        } catch (err) {
            console.error('Failed to assign driver:', err);
            alert('Assignment failed');
        }
    };

    const handleWhatsAppDelivery = (order: any) => {
        const address = `${order.customer.address?.street}, ${order.customer.address?.city} - ${order.customer.address?.pincode} ${order.customer.address?.landmark ? '(' + order.customer.address.landmark + ')' : ''}`;
        const locationLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

        const text = `*New Delivery Assignment 🚛*%0A%0AOrder #${order.orderId || order._id.slice(-6)}%0ACustomer: *${order.customer.name}*%0APhone: ${order.customer.phone}%0A%0A*Address:*%0A${address}%0A%0A*Google Maps:*%0A${locationLink}%0A%0A*Items:*%0A${order.items.map((i: any) => `- ${i.name} (x${i.qty}kg)`).join('%0A')}%0A%0ATotal to Collect: *₹${order.totalAmount}*%0A%0A*Assigned to:* ${order.driverName || 'Pending'}%0A%0APlease confirm pickup.`;
        window.open(`https://wa.me/?text=${text}`, '_blank');
    };

    const saveProduct = async () => {
        if (!editingProduct) return;
        if (!editName.trim()) {
            alert("Please enter a product name");
            return;
        }
        if (!editPrice || editPrice <= 0) {
            alert("Please enter a valid price");
            return;
        }
        if (!editImage.trim()) {
            alert("Please provide a product image");
            return;
        }

        setIsSavingProduct(true);
        try {
            await updateProduct(editingProduct.id, {
                name: editName.trim(),
                categoryId: editCategory || editingProduct.categoryId,
                description: editDescription.trim(),
                pricePerKg: editPrice,
                image: editImage.trim(),
                secondaryImage: editSecondaryImage.trim()
            });
            alert("✅ Product updated successfully!");
            setEditingProduct(null);
            setEditSecondaryImage('');
        } catch (err: any) {
            console.error("Failed to save product:", err);
            alert(`Failed to update product: ${err.message || 'Please check admin permissions or network connection.'}`);
        } finally {
            setIsSavingProduct(false);
        }
    };

    const handleAddProduct = async () => {
        if (!newName.trim() || !newPrice || !newImage.trim()) {
            alert("Please fill all required fields (Name, Price, Image)");
            return;
        }

        try {
            await addProduct({
                id: '',
                name: newName.trim(),
                pricePerKg: newPrice,
                categoryId: newCategory || categories[0]?.id || '1',
                description: newDescription.trim(),
                image: newImage.trim(),
                secondaryImage: newSecondaryImage.trim()
            });

            alert("✅ Product added successfully!");
            setIsAddingProduct(false);
            // Reset form
            setNewName('');
            setNewPrice(0);
            setNewDescription('');
            setNewImage('');
            setNewSecondaryImage('');
        } catch (err: any) {
            console.error("Failed to add product:", err);
            alert(`Failed to add product: ${err.message || 'Please check admin permissions.'}`);
        }
    };

    const handleDeleteProduct = async (id: string) => {
        if (window.confirm("Are you sure you want to delete this product?")) {
            try {
                await deleteProduct(id);
                alert("✅ Product deleted successfully!");
            } catch (err: any) {
                console.error("Failed to delete product:", err);
                alert(`Failed to delete product: ${err.message || 'Please check admin permissions.'}`);
            }
        }
    };

    const handleAddCategory = async () => {
        if (!catName || !catImage) {
            alert("Please fill name and image");
            return;
        }

        await addCategory({
            id: Date.now().toString(),
            name: catName,
            description: catDesc,
            image: catImage
        });

        setIsAddingCategory(false);
        setCatName('');
        setCatDesc('');
        setCatImage('');
    };

    const saveCategory = () => {
        if (editingCategory) {
            updateCategory(editingCategory.id, {
                name: editCatName,
                description: editCatDesc,
                image: editCatImage
            });
            setEditingCategory(null);
        }
    };

    const handleDeleteCategory = (id: string) => {
        if (window.confirm("Are you sure you want to delete this category? This might affect products using it.")) {
            deleteCategory(id);
        }
    };

    const handleAddZone = async () => {
        if (!zoneName.trim() || !zoneCity.trim() || !zonePincodes.trim()) {
            alert('Please fill Location Name, City, and at least one 6-digit Pincode');
            return;
        }

        const pins = zonePincodes
            .split(/[,;\s]+/)
            .map(p => p.trim())
            .filter(p => p.length === 6);

        if (pins.length === 0) {
            alert('Please enter valid 6-digit pincode(s) separated by comma (e.g. 690502)');
            return;
        }

        await addZone({
            name: zoneName.trim(),
            city: zoneCity.trim(),
            pincodes: Array.from(new Set(pins)),
            deliveryFee: Number(zoneFee) || 0,
            isActive: true,
            note: zoneNote.trim() || undefined
        });

        alert('✅ Delivery Location added successfully!');
        setIsAddingZone(false);
        setZoneName('');
        setZoneCity('Kayamkulam');
        setZonePincodes('');
        setZoneFee(0);
        setZoneNote('');
    };

    const handleSaveZone = async () => {
        if (!editingZone) return;
        if (!editZoneName.trim() || !editZoneCity.trim() || !editZonePincodes.trim()) {
            alert('Please fill Location Name, City, and at least one 6-digit Pincode');
            return;
        }

        const pins = editZonePincodes
            .split(/[,;\s]+/)
            .map(p => p.trim())
            .filter(p => p.length === 6);

        if (pins.length === 0) {
            alert('Please enter valid 6-digit pincode(s) separated by comma (e.g. 690502)');
            return;
        }

        await updateZone(editingZone.id, {
            name: editZoneName.trim(),
            city: editZoneCity.trim(),
            pincodes: Array.from(new Set(pins)),
            deliveryFee: Number(editZoneFee) || 0,
            isActive: editZoneActive,
            note: editZoneNote.trim() || undefined
        });

        alert('✅ Location updated successfully!');
        setEditingZone(null);
    };

    return (
        <div className="min-h-screen bg-gray-50 flex">
            {/* Sidebar */}
            <div className="w-64 bg-white border-r border-gray-200 p-6 flex flex-col">
                <div className="mb-8 flex items-center gap-3 text-primary font-bold text-xl">
                    <span>Admin Panel</span>
                </div>

                <nav className="flex-1 space-y-2">
                    <button
                        onClick={() => setActiveTab('products')}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${activeTab === 'products' ? 'bg-primary text-white shadow-md' : 'text-gray-600 hover:bg-gray-50'}`}
                    >
                        <Edit size={20} /> Products
                    </button>
                    <button
                        onClick={() => setActiveTab('categories')}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${activeTab === 'categories' ? 'bg-primary text-white shadow-md' : 'text-gray-600 hover:bg-gray-50'}`}
                    >
                        <LayoutGrid size={20} /> Categories
                    </button>
                    <button
                        onClick={() => setActiveTab('locations')}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${activeTab === 'locations' ? 'bg-primary text-white shadow-md' : 'text-gray-600 hover:bg-gray-50'}`}
                    >
                        <MapPin size={20} /> Locations
                    </button>
                    <button
                        onClick={() => setActiveTab('orders')}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${activeTab === 'orders' ? 'bg-primary text-white shadow-md' : 'text-gray-600 hover:bg-gray-50'}`}
                    >
                        <Save size={20} /> Orders
                    </button>
                </nav>

                <button
                    onClick={handleLogout}
                    className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-600 hover:bg-red-50 hover:text-red-500 transition-colors mt-auto"
                >
                    <LogOut size={20} /> Logout
                </button>
            </div>

            {/* Main Content */}
            <div className="flex-1 p-8 overflow-y-auto">
                <div className="flex justify-between items-center mb-8">
                    <h1 className="text-2xl font-bold text-gray-800">
                        {activeTab === 'products' ? 'Product Management' : 
                         activeTab === 'categories' ? 'Category Management' : 
                         activeTab === 'locations' ? 'Delivery Locations & Service Areas' : 'Order Management'}
                    </h1>
                    <div className="flex gap-4">
                        {activeTab === 'products' ? (
                            <button
                                onClick={() => setIsAddingProduct(true)}
                                className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-bold shadow-md hover:bg-red-800 transition-colors"
                            >
                                + Add Product
                            </button>
                        ) : activeTab === 'categories' ? (
                            <button
                                onClick={() => setIsAddingCategory(true)}
                                className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-bold shadow-md hover:bg-red-800 transition-colors"
                            >
                                + Add Category
                            </button>
                        ) : activeTab === 'locations' ? (
                            <button
                                onClick={() => {
                                    setIsAddingZone(true);
                                    setZoneName('');
                                    setZoneCity('Kayamkulam');
                                    setZonePincodes('');
                                    setZoneFee(0);
                                    setZoneNote('');
                                }}
                                className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-bold shadow-md hover:bg-red-800 transition-colors flex items-center gap-1.5"
                            >
                                <MapPin size={16} /> + Add Location
                            </button>
                        ) : (
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => {
                                        audioRef.current?.play().catch((e: any) => alert('Allow sound: ' + e));
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1 bg-yellow-50 text-yellow-700 rounded-lg text-xs font-bold border border-yellow-100 hover:bg-yellow-100 transition-colors"
                                    title="Test notification sound"
                                >
                                    🔔 Test Sound
                                </button>
                                <button
                                    onClick={async () => {
                                        try {
                                            const token = await auth.currentUser?.getIdToken();
                                            const res = await fetch(`${getApiBaseUrl()}/api/orders/admin`, {
                                                headers: token ? { 'Authorization': `Bearer ${token}` } : {}
                                            });
                                            if (res.ok) {
                                                const data = await res.json();
                                                setOrders(data);
                                            }
                                        } catch (err) {
                                            console.error('Failed to refresh admin orders:', err);
                                        }
                                    }}
                                    className="text-primary hover:bg-red-50 px-3 py-1 rounded-lg text-sm font-bold transition-colors"
                                >
                                    Refresh List
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {activeTab === 'products' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {products.map((product) => (
                            // ... Product card remains similar
                            <motion.div
                                layout
                                key={product.id}
                                className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition-shadow"
                            >
                                <div className="relative h-48 bg-gray-100">
                                    <img
                                        src={product.image}
                                        alt={product.name}
                                        className="w-full h-full object-cover"
                                    />
                                    {product.secondaryImage && (
                                        <div className="absolute bottom-2 left-2 w-10 h-10 rounded-lg overflow-hidden border-2 border-white shadow-md bg-white">
                                            <img src={product.secondaryImage} alt="Secondary" className="w-full h-full object-cover" />
                                        </div>
                                    )}
                                    <div className="absolute top-3 right-3 flex gap-2">
                                        <button
                                            onClick={() => {
                                                setEditingProduct(product);
                                                setEditName(product.name);
                                                setEditCategory(product.categoryId);
                                                setEditDescription(product.description || '');
                                                setEditPrice(product.pricePerKg);
                                                setEditImage(product.image);
                                                setEditSecondaryImage(product.secondaryImage || '');
                                            }}
                                            className="p-2 bg-white/90 backdrop-blur-sm rounded-lg hover:bg-white text-gray-700 shadow-sm transition-all"
                                        >
                                            <Edit size={16} />
                                        </button>
                                        <button
                                            onClick={() => handleDeleteProduct(product.id)}
                                            className="p-2 bg-white/90 backdrop-blur-sm rounded-lg hover:bg-red-50 text-red-500 shadow-sm transition-all"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>
                                <div className="p-5">
                                    <div className="flex justify-between items-start mb-2">
                                        <div>
                                            <h3 className="font-bold text-gray-800 text-lg">{product.name}</h3>
                                            <p className="text-gray-500 text-sm">
                                                Category: {categories.find(c => c.id === product.categoryId)?.name || product.categoryId}
                                            </p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-xs text-gray-500 uppercase font-bold tracking-wider">Daily Rate</p>
                                            <p className="font-bold text-xl text-primary">₹{product.pricePerKg}<span className="text-sm font-normal text-gray-400">/kg</span></p>
                                        </div>
                                    </div>
                                    
                                    {/* Availability Buttons */}
                                    <div className="flex items-center gap-2 mt-4 pt-4 border-t border-gray-100">
                                        <button
                                            onClick={() => updateProduct(product.id, { isAvailable: true })}
                                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${product.isAvailable ? 'bg-green-500 text-white shadow-sm' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'}`}
                                        >
                                            Available
                                        </button>
                                        <button
                                            onClick={() => updateProduct(product.id, { isAvailable: false })}
                                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all ${!product.isAvailable ? 'bg-red-500 text-white shadow-sm' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'}`}
                                        >
                                            Unavailable
                                        </button>
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                ) : activeTab === 'categories' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {categories.map((cat) => (
                            <motion.div
                                layout
                                key={cat.id}
                                className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden hover:shadow-md transition-shadow"
                            >
                                <div className="relative h-40 bg-gray-100">
                                    <img
                                        src={cat.image}
                                        alt={cat.name}
                                        className="w-full h-full object-cover"
                                    />
                                    <div className="absolute top-3 right-3 flex gap-2">
                                        <button
                                            onClick={() => {
                                                setEditingCategory(cat);
                                                setEditCatName(cat.name);
                                                setEditCatDesc(cat.description || '');
                                                setEditCatImage(cat.image);
                                            }}
                                            className="p-2 bg-white/90 backdrop-blur-sm rounded-lg hover:bg-white text-gray-700 shadow-sm transition-all"
                                        >
                                            <Edit size={16} />
                                        </button>
                                        <button
                                            onClick={() => handleDeleteCategory(cat.id)}
                                            className="p-2 bg-white/90 backdrop-blur-sm rounded-lg hover:bg-red-50 text-red-500 shadow-sm transition-all"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </div>
                                <div className="p-4">
                                    <h3 className="font-bold text-gray-800 text-lg">{cat.name}</h3>
                                    <p className="text-gray-500 text-sm line-clamp-1">{cat.description}</p>
                                </div>
                            </motion.div>
                        ))}
                    </div>
                ) : activeTab === 'locations' ? (
                    <div className="space-y-6">
                        {/* Service Area Info Banner */}
                        <div className="bg-gradient-to-r from-red-500/10 via-amber-500/10 to-transparent border border-red-200/50 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div className="flex items-start gap-3.5">
                                <div className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center shrink-0 shadow-md">
                                    <MapPin size={20} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-900 text-base">Service Area Access Control</h3>
                                    <p className="text-gray-600 text-xs mt-1 max-w-2xl leading-relaxed">
                                        Orders on checkout are restricted strictly to the active locations and pincodes below. Non-serviceable customers will see a clear message that their area is coming soon. You can expand to new towns or pincodes anytime!
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className="px-3 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-700 shadow-sm">
                                    {zones.filter(z => z.isActive).length} Active Zones
                                </span>
                                <span className="px-3 py-1.5 bg-primary/10 border border-primary/20 rounded-xl text-xs font-bold text-primary">
                                    {zones.filter(z => z.isActive).reduce((acc, z) => acc + z.pincodes.length, 0)} Pincodes Allowed
                                </span>
                            </div>
                        </div>

                        {/* Locations List */}
                        {zones.length === 0 ? (
                            <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center">
                                <MapPin size={40} className="mx-auto text-gray-300 mb-3" />
                                <h4 className="font-bold text-gray-800 text-lg">No Delivery Locations Configured</h4>
                                <p className="text-gray-500 text-sm max-w-sm mx-auto mt-1 mb-6">
                                    Add your first location (e.g., Kayamkulam Town - 690502) to start accepting customer orders.
                                </p>
                                <button
                                    onClick={() => {
                                        setIsAddingZone(true);
                                        setZoneName('Kayamkulam Town');
                                        setZoneCity('Kayamkulam');
                                        setZonePincodes('690502');
                                        setZoneFee(0);
                                        setZoneNote('Primary delivery hub');
                                    }}
                                    className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-bold shadow-md hover:bg-red-800 transition-colors"
                                >
                                    + Add Default Location
                                </button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                {zones.map((zone) => (
                                    <motion.div
                                        layout
                                        key={zone.id}
                                        className={`bg-white rounded-2xl border transition-all overflow-hidden flex flex-col justify-between ${
                                            zone.isActive 
                                                ? 'border-gray-200 shadow-sm hover:shadow-md' 
                                                : 'border-gray-200/60 bg-gray-50/50 opacity-80'
                                        }`}
                                    >
                                        <div className="p-5">
                                            <div className="flex items-start justify-between gap-3 mb-3">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h4 className="font-bold text-gray-900 text-lg">{zone.name}</h4>
                                                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                                                            zone.isActive 
                                                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                                                                : 'bg-gray-200 text-gray-600'
                                                        }`}>
                                                            {zone.isActive ? 'Active' : 'Inactive'}
                                                        </span>
                                                    </div>
                                                    <p className="text-xs text-gray-500 font-medium mt-0.5">{zone.city}</p>
                                                </div>

                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        onClick={() => {
                                                            setEditingZone(zone);
                                                            setEditZoneName(zone.name);
                                                            setEditZoneCity(zone.city);
                                                            setEditZonePincodes(zone.pincodes.join(', '));
                                                            setEditZoneFee(zone.deliveryFee || 0);
                                                            setEditZoneNote(zone.note || '');
                                                            setEditZoneActive(zone.isActive);
                                                        }}
                                                        className="p-2 bg-gray-50 hover:bg-gray-100 rounded-lg text-gray-600 transition-colors"
                                                        title="Edit Location"
                                                    >
                                                        <Edit size={16} />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            if (window.confirm(`Are you sure you want to delete "${zone.name}"?`)) {
                                                                deleteZone(zone.id);
                                                            }
                                                        }}
                                                        className="p-2 bg-gray-50 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-lg transition-colors"
                                                        title="Delete Location"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>

                                            {zone.note && (
                                                <p className="text-xs text-gray-500 mb-4 bg-gray-50 p-2.5 rounded-lg border border-gray-100 italic">
                                                    "{zone.note}"
                                                </p>
                                            )}

                                            <div className="space-y-3">
                                                <div>
                                                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                                        Serviceable Pincodes ({zone.pincodes.length})
                                                    </p>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {zone.pincodes.map((pin) => (
                                                            <span
                                                                key={pin}
                                                                className="px-2.5 py-1 bg-primary/5 text-primary border border-primary/15 rounded-lg text-xs font-bold"
                                                            >
                                                                {pin}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs">
                                                    <span className="text-gray-500 font-medium">Delivery Fee:</span>
                                                    <span className="font-bold text-gray-900">
                                                        {zone.deliveryFee > 0 ? `₹${zone.deliveryFee}` : 'Free Delivery'}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="p-4 bg-gray-50/80 border-t border-gray-100 flex items-center justify-between">
                                            <span className="text-xs text-gray-600 font-medium">
                                                {zone.isActive ? '✅ Accepting orders' : '⏸️ Orders paused'}
                                            </span>
                                            <button
                                                onClick={() => toggleZone(zone.id)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm ${
                                                    zone.isActive
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-gray-300 text-gray-700 hover:bg-gray-400'
                                                }`}
                                            >
                                                {zone.isActive ? 'Pause' : 'Activate'}
                                            </button>
                                        </div>
                                    </motion.div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    // Orders List
                    <div className="space-y-4">
                        {orders.map(order => (
                            <div key={order._id} className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 relative group">
                                <button
                                    onClick={() => handleDeleteOrder(order._id)}
                                    className="absolute top-4 right-4 p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                                    title="Delete Order"
                                >
                                    <Trash2 size={18} />
                                </button>

                                <div className="flex justify-between items-start mb-4">
                                    <div>
                                        <h3 className="font-bold text-lg">Order #{order.orderId || order._id.slice(-6)}</h3>
                                        <div className="text-sm text-gray-600 mt-1">
                                            <p><span className="font-medium text-gray-800">{order.customer.name}</span> ({order.customer.phone})</p>
                                            <p className="text-xs text-gray-500 max-w-xs mt-0.5">
                                                {order.customer.address?.street}, {order.customer.address?.city} - {order.customer.address?.pincode}
                                                {order.customer.address?.landmark && <span className="block italic">Landmark: {order.customer.address.landmark}</span>}
                                            </p>
                                            <p className="text-xs text-gray-400 mt-1">{new Date(order.createdAt).toLocaleString()}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 mr-10">
                                        <select
                                            value={order.status}
                                            onChange={(e) => handleUpdateStatus(order._id, e.target.value)}
                                            className="px-3 py-1 rounded-full text-sm font-bold border border-gray-200 bg-gray-50 outline-none"
                                        >
                                            <option value="Pending Payment">Pending Payment</option>
                                            <option value="Placed">Placed</option>
                                            <option value="Confirmed">Confirmed</option>
                                            <option value="On the Way">On the Way</option>
                                            <option value="Delivered">Delivered</option>
                                            <option value="Cancelled">Cancelled</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="flex justify-between items-end mt-4">
                                    <div>
                                        <p className="text-sm font-bold text-gray-700">Items:</p>
                                        <ul className="text-sm text-gray-600">
                                            {order.items.map((i: any, idx: number) => (
                                                <li key={idx}>{i.name} x {i.qty}kg</li>
                                            ))}
                                        </ul>

                                        {/* Payment Info */}
                                         <div className="mt-3 space-y-1">
                                            <p className="text-sm font-bold text-gray-700">
                                                Payment: <span className="font-normal">{order.paymentMethod}</span>
                                                {order.paymentMethod === 'PHONEPE' && order.paymentStatus && (
                                                    <span className={`ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                        order.paymentStatus === 'PAID'
                                                            ? 'bg-emerald-100 text-emerald-700'
                                                            : order.paymentStatus === 'PENDING'
                                                            ? 'bg-amber-100 text-amber-700'
                                                            : 'bg-red-100 text-red-700'
                                                    }`}>
                                                        {order.paymentStatus}
                                                    </span>
                                                )}
                                            </p>
                                            {order.merchantTransactionId && (
                                                <p className="text-[11px] font-mono text-gray-500">
                                                    Txn Ref: {order.merchantTransactionId}
                                                </p>
                                            )}
                                            {order.phonepeTransactionId && (
                                                <p className="text-[11px] font-mono text-gray-500">
                                                    PhonePe ID: {order.phonepeTransactionId}
                                                </p>
                                            )}
                                            {order.paymentMethod === 'Online' && order.paymentProof && (
                                                <a
                                                    href={order.paymentProof}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-block mt-1 text-xs font-bold text-blue-600 hover:text-blue-800 underline"
                                                >
                                                    View Payment Proof
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                    <div className="text-right space-y-2">
                                        <p className="font-bold text-xl mb-1">₹{order.totalAmount}</p>
                                        
                                        {order.driverName ? (
                                            <div className="flex flex-col items-end">
                                                <div className="bg-blue-50 text-blue-700 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border border-blue-100">
                                                    <User size={14} />
                                                    Assigned: {order.driverName}
                                                </div>
                                                <button
                                                    onClick={() => setAssigningOrder(order)}
                                                    className="text-[10px] text-gray-400 font-bold hover:text-primary mt-1 underline"
                                                >
                                                    Change Driver
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                onClick={() => setAssigningOrder(order)}
                                                className="w-full bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-blue-700 flex items-center justify-center gap-2 transition-all shadow-sm shadow-blue-600/20"
                                            >
                                                <User size={16} />
                                                Assign Driver
                                            </button>
                                        )}

                                        <button
                                            onClick={() => handleWhatsAppDelivery(order)}
                                            className="w-full bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-green-700 flex items-center justify-center gap-2 transition-all shadow-sm shadow-green-600/20"
                                        >
                                            <TrendingUp size={16} />
                                            WhatsApp Fleet
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Edit Modal */}
            <AnimatePresence>
                {editingProduct && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setEditingProduct(null)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl focus:outline-none"
                            onClick={e => e.stopPropagation()}
                            onPaste={(e) => {
                                const target = e.target as HTMLElement;
                                if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
                                if (editingProduct) {
                                    handlePasteImageOrUrl(e, 'products', editingProduct.id, setEditImage, 'editImage');
                                }
                            }}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-xl font-bold text-gray-900">Edit Product</h3>
                                <button onClick={() => setEditingProduct(null)} className="text-gray-400 hover:text-gray-600">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-2">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Product Name</label>
                                    <input
                                        type="text"
                                        value={editName}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setEditName(e.target.value)}
                                        onPaste={(e) => {
                                            const text = e.clipboardData.getData('text');
                                            if (text) {
                                                e.preventDefault();
                                                setEditName(text);
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        placeholder="Product Name"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
                                    <select
                                        value={editCategory}
                                        onChange={(e: ChangeEvent<HTMLSelectElement>) => setEditCategory(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                    >
                                        {categories.map(cat => (
                                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                                    <textarea
                                        value={editDescription}
                                        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setEditDescription(e.target.value)}
                                        onPaste={(e) => {
                                            const text = e.clipboardData.getData('text');
                                            if (text) {
                                                e.preventDefault();
                                                setEditDescription(text);
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        rows={3}
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Price per Kg (₹)</label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={editPrice === 0 ? '' : editPrice}
                                        placeholder="0"
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                            const val = e.target.value.replace(/[^0-9.]/g, '');
                                            setEditPrice(val === '' ? 0 : Number(val));
                                        }}
                                        onPaste={(e) => {
                                            e.preventDefault();
                                            const pasted = e.clipboardData.getData('text').replace(/[^0-9.]/g, '');
                                            if (pasted) {
                                                setEditPrice(Number(pasted));
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Product Image</label>

                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => editingProduct && handlePasteImageOrUrl(e, 'products', editingProduct.id, setEditImage, 'editImage')}
                                        className="mb-3 h-48 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {editImage ? (
                                            <>
                                                <img src={editImage} alt="Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2.5 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'editImage' ? 'Uploading...' : 'Upload New Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file && editingProduct) {
                                                        handleImageFileChange(file, 'products', editingProduct.id, setEditImage, 'editImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">
                                            OR paste an image URL below
                                        </p>
                                        <input
                                            type="text"
                                            value={editImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setEditImage(e.target.value)}
                                            onPaste={(e) => editingProduct && handlePasteImageOrUrl(e, 'products', editingProduct.id, setEditImage, 'editImage')}
                                            placeholder="https://example.com/image.jpg"
                                            className="w-full mt-2 px-3 py-2 text-sm rounded-md border border-gray-200 focus:ring-1 focus:ring-primary focus:border-transparent outline-none"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Secondary Image (Optional)</label>

                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => editingProduct && handlePasteImageOrUrl(e, 'products', `${editingProduct.id}_sec`, setEditSecondaryImage, 'editSecondaryImage')}
                                        className="mb-3 h-40 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {editSecondaryImage ? (
                                            <>
                                                <img src={editSecondaryImage} alt="Secondary Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No secondary image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2.5 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'editSecondaryImage' ? 'Uploading...' : 'Upload Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file && editingProduct) {
                                                        handleImageFileChange(file, 'products', `${editingProduct.id}_sec`, setEditSecondaryImage, 'editSecondaryImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">
                                            OR paste URL below
                                        </p>
                                        <input
                                            type="text"
                                            value={editSecondaryImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setEditSecondaryImage(e.target.value)}
                                            onPaste={(e) => editingProduct && handlePasteImageOrUrl(e, 'products', `${editingProduct.id}_sec`, setEditSecondaryImage, 'editSecondaryImage')}
                                            placeholder="https://example.com/secondary-image.jpg"
                                            className="w-full mt-2 px-3 py-2 text-sm rounded-md border border-gray-200 focus:ring-1 focus:ring-primary focus:border-transparent outline-none"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setEditingProduct(null)}
                                    disabled={isSavingProduct}
                                    className="px-6 py-2.5 rounded-lg border border-gray-300 font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={saveProduct}
                                    disabled={isSavingProduct}
                                    className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                                >
                                    {isSavingProduct ? (
                                        <>
                                            <Loader2 size={18} className="animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        <>
                                            <Save size={18} />
                                            Save Changes
                                        </>
                                    )}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
            {/* Add Product Modal */}
            <AnimatePresence>
                {isAddingProduct && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setIsAddingProduct(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl focus:outline-none"
                            onClick={e => e.stopPropagation()}
                            onPaste={(e) => {
                                const target = e.target as HTMLElement;
                                if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
                                handlePasteImageOrUrl(e, 'products', `prod_${Date.now()}`, setNewImage, 'newImage');
                            }}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-xl font-bold text-gray-900">Add New Product</h3>
                                <button onClick={() => setIsAddingProduct(false)} className="text-gray-400 hover:text-gray-600">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Product Name</label>
                                    <input
                                        type="text"
                                        value={newName}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setNewName(e.target.value)}
                                        onPaste={(e) => {
                                            const text = e.clipboardData.getData('text');
                                            if (text) {
                                                e.preventDefault();
                                                setNewName(text);
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        placeholder="e.g. Chicken Lollipops"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
                                    <select
                                        value={newCategory}
                                        onChange={(e: ChangeEvent<HTMLSelectElement>) => setNewCategory(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                    >
                                        {categories.map(cat => (
                                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Price per Kg (₹)</label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={newPrice === 0 ? '' : newPrice}
                                        placeholder="e.g. 450"
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                            const val = e.target.value.replace(/[^0-9.]/g, '');
                                            setNewPrice(val === '' ? 0 : Number(val));
                                        }}
                                        onPaste={(e) => {
                                            e.preventDefault();
                                            const pasted = e.clipboardData.getData('text').replace(/[^0-9.]/g, '');
                                            if (pasted) {
                                                setNewPrice(Number(pasted));
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                                    <textarea
                                        value={newDescription}
                                        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setNewDescription(e.target.value)}
                                        onPaste={(e) => {
                                            const text = e.clipboardData.getData('text');
                                            if (text) {
                                                e.preventDefault();
                                                setNewDescription(text);
                                            }
                                        }}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        rows={3}
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Product Image</label>
                                    
                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => handlePasteImageOrUrl(e, 'products', `prod_${Date.now()}`, setNewImage, 'newImage')}
                                        className="mb-3 h-40 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {newImage ? (
                                            <>
                                                <img src={newImage} alt="Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'newImage' ? 'Uploading...' : 'Upload Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                        handleImageFileChange(file, 'products', `prod_${Date.now()}`, setNewImage, 'newImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">OR paste URL</p>
                                        <input
                                            type="text"
                                            value={newImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setNewImage(e.target.value)}
                                            onPaste={(e) => handlePasteImageOrUrl(e, 'products', `prod_${Date.now()}`, setNewImage, 'newImage')}
                                            placeholder="https://example.com/image.jpg"
                                            className="w-full mt-1 px-3 py-2 text-sm rounded-md border border-gray-200"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Secondary Image (Optional)</label>
                                    
                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => handlePasteImageOrUrl(e, 'products', `prod_sec_${Date.now()}`, setNewSecondaryImage, 'newSecondaryImage')}
                                        className="mb-3 h-40 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {newSecondaryImage ? (
                                            <>
                                                <img src={newSecondaryImage} alt="Secondary Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No secondary image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'newSecondaryImage' ? 'Uploading...' : 'Upload Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                        handleImageFileChange(file, 'products', `prod_sec_${Date.now()}`, setNewSecondaryImage, 'newSecondaryImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">OR paste URL</p>
                                        <input
                                            type="text"
                                            value={newSecondaryImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setNewSecondaryImage(e.target.value)}
                                            onPaste={(e) => handlePasteImageOrUrl(e, 'products', `prod_sec_${Date.now()}`, setNewSecondaryImage, 'newSecondaryImage')}
                                            placeholder="https://example.com/secondary-image.jpg"
                                            className="w-full mt-1 px-3 py-2 text-sm rounded-md border border-gray-200"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setIsAddingProduct(false)}
                                    className="px-6 py-2.5 rounded-lg border border-gray-300 font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleAddProduct}
                                    className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2"
                                >
                                    <Save size={18} />
                                    Add Product
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Add Category Modal */}
            <AnimatePresence>
                {isAddingCategory && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setIsAddingCategory(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-xl font-bold text-gray-900">Add New Category</h3>
                                <button onClick={() => setIsAddingCategory(false)} className="text-gray-400 hover:text-gray-600">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category Name</label>
                                    <input
                                        type="text"
                                        value={catName}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setCatName(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        placeholder="e.g. Exotic Meats"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                                    <textarea
                                        value={catDesc}
                                        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setCatDesc(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        rows={2}
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category Image</label>
                                    
                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => handlePasteImageOrUrl(e, 'categories', `cat_${Date.now()}`, setCatImage, 'catImage')}
                                        className="mb-3 h-40 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {catImage ? (
                                            <>
                                                <img src={catImage} alt="Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'catImage' ? 'Uploading...' : 'Upload Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file) {
                                                        handleImageFileChange(file, 'categories', `cat_${Date.now()}`, setCatImage, 'catImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">OR paste URL</p>
                                        <input
                                            type="text"
                                            value={catImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setCatImage(e.target.value)}
                                            onPaste={(e) => handlePasteImageOrUrl(e, 'categories', `cat_${Date.now()}`, setCatImage, 'catImage')}
                                            placeholder="https://example.com/cat.jpg"
                                            className="w-full mt-1 px-3 py-2 text-sm rounded-md border border-gray-200"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setIsAddingCategory(false)}
                                    className="px-6 py-2.5 rounded-lg border border-gray-300 font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleAddCategory}
                                    className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2"
                                >
                                    <Save size={18} />
                                    Add Category
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Edit Category Modal */}
            <AnimatePresence>
                {editingCategory && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setEditingCategory(null)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="text-xl font-bold text-gray-900">Edit Category</h3>
                                <button onClick={() => setEditingCategory(null)} className="text-gray-400 hover:text-gray-600">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category Name</label>
                                    <input
                                        type="text"
                                        value={editCatName}
                                        onChange={(e: ChangeEvent<HTMLInputElement>) => setEditCatName(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                                    <textarea
                                        value={editCatDesc}
                                        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setEditCatDesc(e.target.value)}
                                        className="w-full px-4 py-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
                                        rows={2}
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Category Image</label>
                                    
                                    {/* Image Preview */}
                                    <div
                                        tabIndex={0}
                                        onPaste={(e) => editingCategory && handlePasteImageOrUrl(e, 'categories', editingCategory.id, setEditCatImage, 'editCatImage')}
                                        className="mb-3 h-40 w-full rounded-lg overflow-hidden border-2 border-dashed border-gray-300 bg-gray-50 flex items-center justify-center relative group focus:outline-none focus:ring-2 focus:ring-primary/20"
                                    >
                                        {editCatImage ? (
                                            <>
                                                <img src={editCatImage} alt="Preview" className="w-full h-full object-contain" />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <p className="text-white font-medium">Click "Upload" to change</p>
                                                </div>
                                            </>
                                        ) : (
                                            <p className="text-gray-400">No image</p>
                                        )}
                                    </div>

                                    {/* Upload Button */}
                                    <div className="flex gap-2">
                                        <label className="flex-1 cursor-pointer bg-white border border-gray-300 rounded-lg py-2 px-4 flex items-center justify-center gap-2 hover:bg-gray-50 transition-colors">
                                            <Upload size={18} className="text-gray-600" />
                                            <span className="text-gray-700 font-medium">
                                                {uploadingField === 'editCatImage' ? 'Uploading...' : 'Upload New Image'}
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                                    const file = e.target.files?.[0];
                                                    if (file && editingCategory) {
                                                        handleImageFileChange(file, 'categories', editingCategory.id, setEditCatImage, 'editCatImage');
                                                    }
                                                }}
                                            />
                                        </label>
                                    </div>

                                    <div className="mt-3">
                                        <p className="text-xs text-center text-gray-500">OR paste URL</p>
                                        <input
                                            type="text"
                                            value={editCatImage}
                                            onChange={(e: ChangeEvent<HTMLInputElement>) => setEditCatImage(e.target.value)}
                                            onPaste={(e) => editingCategory && handlePasteImageOrUrl(e, 'categories', editingCategory.id, setEditCatImage, 'editCatImage')}
                                            className="w-full mt-1 px-3 py-2 text-sm rounded-md border border-gray-200"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setEditingCategory(null)}
                                    className="px-6 py-2.5 rounded-lg border border-gray-300 font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={saveCategory}
                                    className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2"
                                >
                                    <Save size={18} />
                                    Save Changes
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Assign Driver Modal */}
            <AnimatePresence>
                {assigningOrder && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center px-4"
                        onClick={() => setAssigningOrder(null)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.9, opacity: 0 }}
                            className="bg-white rounded-[32px] w-full max-w-md p-8 shadow-2xl relative overflow-hidden"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="absolute -top-10 -right-10 w-32 h-32 bg-blue-50 rounded-full blur-3xl opacity-50"></div>
                            
                            <div className="flex justify-between items-center mb-8 relative">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-blue-100 flex items-center justify-center text-blue-600">
                                        <User size={20} />
                                    </div>
                                    <h3 className="text-xl font-black text-gray-900 tracking-tight">Assign Fleet</h3>
                                </div>
                                <button onClick={() => setAssigningOrder(null)} className="text-gray-400 hover:text-gray-600 p-2">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="space-y-6 relative">
                                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 mb-2">
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 italic">Assigning Order</p>
                                    <p className="font-bold text-gray-800">#{assigningOrder.orderId || assigningOrder._id.slice(-6)}</p>
                                </div>

                                <div className="space-y-3 pb-2 border-b border-gray-50">
                                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest pl-2 mb-2">Select Active Fleet</label>
                                    <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                                        {availableDrivers.filter(d => d.status === 'online').length === 0 ? (
                                            <p className="text-xs text-gray-400 italic p-6 text-center bg-gray-50 rounded-3xl">No fleet members are currently online</p>
                                        ) : (
                                            availableDrivers.filter(d => d.status === 'online').map(driver => (
                                                <button
                                                    key={driver.id}
                                                    onClick={() => {
                                                        setDriverName(driver.name);
                                                        setDriverEmail(driver.email);
                                                    }}
                                                    className={`w-full p-4 rounded-2xl border-2 transition-all flex items-center justify-between group ${
                                                        driverEmail === driver.email 
                                                        ? 'border-blue-500 bg-blue-50' 
                                                        : 'border-gray-50 hover:border-gray-200 bg-white'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
                                                        <div className="text-left">
                                                            <p className="text-sm font-bold text-gray-800">{driver.name}</p>
                                                            <p className="text-[10px] text-gray-500 font-medium">{driver.email}</p>
                                                        </div>
                                                    </div>
                                                    {driverEmail === driver.email && <CheckCircle2 size={16} className="text-blue-500" />}
                                                </button>
                                            ))
                                        )}
                                    </div>
                                </div>

                                <div className="pt-2">
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest pl-2 mb-3">Or Add Custom Details</p>
                                    <div className="grid grid-cols-2 gap-3">
                                        <input
                                            type="text"
                                            value={driverName}
                                            onChange={(e) => setDriverName(e.target.value)}
                                            placeholder="Driver Name"
                                            className="w-full px-4 py-3 rounded-xl border-2 border-gray-100 focus:border-blue-500 outline-none transition-all font-bold text-xs"
                                        />
                                        <input
                                            type="email"
                                            value={driverEmail}
                                            onChange={(e) => setDriverEmail(e.target.value)}
                                            placeholder="Driver Email"
                                            className="w-full px-4 py-3 rounded-xl border-2 border-gray-100 focus:border-blue-500 outline-none transition-all font-bold text-xs"
                                        />
                                    </div>
                                </div>

                                <button
                                    onClick={handleAssignDriver}
                                    className="w-full py-4 bg-blue-600 text-white rounded-2xl font-black text-sm uppercase tracking-widest shadow-xl shadow-blue-600/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                                >
                                    Confirm Assignment
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Add Delivery Location Modal */}
            <AnimatePresence>
                {isAddingZone && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setIsAddingZone(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="bg-white rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                                        <MapPin size={22} />
                                    </div>
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-900">Add Delivery Location</h3>
                                        <p className="text-xs text-gray-500">Allow customers in this area to place orders</p>
                                    </div>
                                </div>
                                <button onClick={() => setIsAddingZone(false)} className="text-gray-400 hover:text-gray-600 p-1">
                                    <X size={22} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Location / Area Name <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={zoneName}
                                        onChange={(e) => setZoneName(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                        placeholder="e.g. Kayamkulam Town, Krishnapuram"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        City / Region <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={zoneCity}
                                        onChange={(e) => setZoneCity(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                        placeholder="e.g. Kayamkulam"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Serviceable Pincodes <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={zonePincodes}
                                        onChange={(e) => setZonePincodes(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium font-mono"
                                        placeholder="e.g. 690502, 690503"
                                    />
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        Enter 6-digit postal codes separated by comma. Only customers in these pincodes can order.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Delivery Fee (₹)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={zoneFee === 0 ? '' : zoneFee}
                                        onChange={(e) => setZoneFee(Number(e.target.value) || 0)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                        placeholder="0 (Free Delivery)"
                                    />
                                    <p className="text-[11px] text-gray-500 mt-1">Leave 0 for free delivery.</p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Internal Note (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={zoneNote}
                                        onChange={(e) => setZoneNote(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                        placeholder="e.g. Primary launch area, Kayamkulam market radius"
                                    />
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setIsAddingZone(false)}
                                    className="px-6 py-2.5 rounded-xl border border-gray-300 font-semibold text-gray-700 hover:bg-gray-50 transition-colors text-sm"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleAddZone}
                                    className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2 text-sm shadow-md"
                                >
                                    <Save size={18} />
                                    Save Location
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Edit Delivery Location Modal */}
            <AnimatePresence>
                {editingZone && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center px-4"
                        onClick={() => setEditingZone(null)}
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="bg-white rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center mb-6">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                                        <Edit size={20} />
                                    </div>
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-900">Edit Delivery Location</h3>
                                        <p className="text-xs text-gray-500">Update zone details, pincodes, or status</p>
                                    </div>
                                </div>
                                <button onClick={() => setEditingZone(null)} className="text-gray-400 hover:text-gray-600 p-1">
                                    <X size={22} />
                                </button>
                            </div>

                            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Location / Area Name <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={editZoneName}
                                        onChange={(e) => setEditZoneName(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        City / Region <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={editZoneCity}
                                        onChange={(e) => setEditZoneCity(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Serviceable Pincodes <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={editZonePincodes}
                                        onChange={(e) => setEditZonePincodes(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium font-mono"
                                    />
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        Separate 6-digit pincodes with commas (e.g. 690502, 690503).
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Delivery Fee (₹)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={editZoneFee === 0 ? '' : editZoneFee}
                                        onChange={(e) => setEditZoneFee(Number(e.target.value) || 0)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                                        Internal Note
                                    </label>
                                    <input
                                        type="text"
                                        value={editZoneNote}
                                        onChange={(e) => setEditZoneNote(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent outline-none text-sm font-medium"
                                    />
                                </div>

                                <div className="pt-2">
                                    <label className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer hover:bg-gray-100 transition-colors border border-gray-200">
                                        <input
                                            type="checkbox"
                                            checked={editZoneActive}
                                            onChange={(e) => setEditZoneActive(e.target.checked)}
                                            className="w-4 h-4 text-primary rounded focus:ring-primary"
                                        />
                                        <div>
                                            <p className="text-xs font-bold text-gray-900">Active Location</p>
                                            <p className="text-[11px] text-gray-500">Uncheck to temporarily pause customer orders in this zone</p>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            <div className="mt-8 flex gap-3 justify-end">
                                <button
                                    onClick={() => setEditingZone(null)}
                                    className="px-6 py-2.5 rounded-xl border border-gray-300 font-semibold text-gray-700 hover:bg-gray-50 transition-colors text-sm"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleSaveZone}
                                    className="px-6 py-2.5 rounded-xl bg-primary text-white font-bold hover:bg-red-800 transition-colors flex items-center gap-2 text-sm shadow-md"
                                >
                                    <Save size={18} />
                                    Update Location
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
