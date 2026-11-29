import type { ChangeEvent } from 'react';
import { PrescriptionData, ClinicalImage } from './types';
import { Image as ImageIcon, Trash2 } from 'lucide-react';

export default function SectionImagesDiag({ data, update }: { data: PrescriptionData, update: (data: Partial<PrescriptionData>) => void }) {
  const procOptions = ['ECG', 'IV Cannulation', 'Urinary Catheterization (Foley)', 'Nasogastric Tube Insertion', 'Tracheostomy Tube Change', 'Nebulization', 'Oxygen Therapy', 'Blood Sample Collection', 'Wound Dressing', 'Drain Removal', 'Suture Removal', 'PICC Dressing', 'Others'];

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    
    if (data.images.length + files.length > 4) {
      alert("Maximum 4 images allowed");
      return;
    }

    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const newImage: ClinicalImage = {
          id: Date.now().toString() + Math.random(),
          url: reader.result as string,
          caption: '',
          site: '',
          notes: ''
        };
        update({ images: [...data.images, newImage] });
      };
      reader.readAsDataURL(file);
    });
  };

  const updateImage = (id: string, updates: Partial<ClinicalImage>) => {
    update({ images: data.images.map(img => img.id === id ? { ...img, ...updates } : img) });
  };

  const toggleProcedure = (item: string) => {
    const current = data.procedures.list;
    const next = current.includes(item) ? current.filter(i => i !== item) : [...current, item];
    update({ procedures: { ...data.procedures, list: next } });
  };

  return (
    <>
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <div className="flex justify-between items-center mb-4 border-b pb-2">
          <h3 className="text-lg font-bold text-gray-800">9. Clinical Images</h3>
          <div className="relative">
            <input type="file" accept="image/*" multiple onChange={handleImageUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            <button className="bg-blue-50 text-blue-600 px-3 py-1 rounded-md text-sm font-medium flex items-center gap-1 hover:bg-blue-100 transition-colors border border-blue-200">
              <ImageIcon className="w-4 h-4" /> Add Images
            </button>
          </div>
        </div>
        
        {data.images.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.images.map((img, idx) => (
              <div key={img.id} className="border border-gray-200 rounded-lg p-3 flex gap-4 bg-gray-50">
                <img src={img.url} alt={`Clinical ${idx+1}`} className="w-24 h-24 object-cover rounded shadow-sm border" />
                <div className="flex-1 space-y-2">
                  <input type="text" placeholder="Caption (e.g. Cellulitis)" className="w-full border-gray-300 rounded text-sm p-1 border" value={img.caption} onChange={e => updateImage(img.id, { caption: e.target.value })} />
                  <input type="text" placeholder="Body Site (e.g. Left Leg)" className="w-full border-gray-300 rounded text-sm p-1 border" value={img.site} onChange={e => updateImage(img.id, { site: e.target.value })} />
                  <input type="text" placeholder="Notes (e.g. Warm, Tender)" className="w-full border-gray-300 rounded text-sm p-1 border" value={img.notes} onChange={e => updateImage(img.id, { notes: e.target.value })} />
                </div>
                <button onClick={() => update({ images: data.images.filter(i => i.id !== img.id) })} className="text-red-500 hover:text-red-700 h-fit self-start">
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">10. Provisional Diagnosis</h3>
        <div className="space-y-4">
          <div><label className="block text-sm font-medium mb-1">Primary Diagnosis</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border font-medium" value={data.diagnosis.primary} onChange={e => update({ diagnosis: { ...data.diagnosis, primary: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Secondary Diagnosis</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.diagnosis.secondary} onChange={e => update({ diagnosis: { ...data.diagnosis, secondary: e.target.value } })} /></div>
          <div><label className="block text-sm font-medium mb-1">Differential Diagnosis (Optional)</label><input type="text" className="w-full border-gray-300 rounded-md p-2 border" value={data.diagnosis.differential} onChange={e => update({ diagnosis: { ...data.diagnosis, differential: e.target.value } })} /></div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4 border-b pb-2">11. Procedures Performed</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
          {procOptions.map(opt => (
            <label key={opt} className="flex items-center space-x-2 text-sm text-gray-700">
              <input type="checkbox" className="rounded text-blue-600 focus:ring-blue-500" checked={data.procedures.list.includes(opt)} onChange={() => toggleProcedure(opt)} />
              <span>{opt}</span>
            </label>
          ))}
        </div>
        <label className="block text-sm font-medium mb-1">Additional Notes</label>
        <textarea className="w-full border-gray-300 rounded-md p-2 border min-h-[80px]" value={data.procedures.notes} onChange={e => update({ procedures: { ...data.procedures, notes: e.target.value } })} />
      </div>
    </>
  );
}
