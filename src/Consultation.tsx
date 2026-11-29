import { useState, useEffect } from 'react';
import { initialPrescriptionData, PrescriptionData } from './components/emr/types';
import EMRForm from './components/emr/EMRForm';
import PDFPreview from './components/emr/PDFPreview';
import { Download, Printer, FileClock, CheckCircle } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';

export default function Consultation() {
  const [data, setData] = useState<PrescriptionData>(() => {
    const saved = localStorage.getItem('xzecure_emr_draft');
    return saved ? JSON.parse(saved) : initialPrescriptionData;
  });
  
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationState, setGenerationState] = useState<'idle' | 'generating' | 'done'>('idle');
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    document.title = 'XzeCure | Prescription';
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      localStorage.setItem('xzecure_emr_draft', JSON.stringify(data));
    }, 1000);
    return () => clearTimeout(timeout);
  }, [data]);

  const updateData = (updates: Partial<PrescriptionData>) => {
    setData(prev => ({ ...prev, ...updates }));
  };

  const generatePDF = async () => {
    setIsGenerating(true);
    setGenerationState('generating');
    setProgress(10);
    setView('preview');
    
    // Wait for DOM to render the preview
    await new Promise(resolve => setTimeout(resolve, 100));
    setProgress(30);

    // Wait for images to load (simulated wait)
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProgress(50);
    
    try {
      const element = document.getElementById('pdf-content');
      if (!element) {
        setGenerationState('idle');
        setProgress(0);
        setIsGenerating(false);
        return;
      }

      setProgress(60);
      const dataUrl = await toJpeg(element, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        style: {
          transform: 'scale(1)',
          transformOrigin: 'top left',
          width: element.offsetWidth + 'px',
          height: element.offsetHeight + 'px'
        }
      });
      
      setProgress(85);

      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgWidth = 210; // A4 width
      const pageHeight = 297; 
      
      const imgHeight = (element.offsetHeight * imgWidth) / element.offsetWidth;
      let heightLeft = imgHeight;
      let position = 0;

      pdf.addImage(dataUrl, 'JPEG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight; 
        pdf.addPage();
        pdf.addImage(dataUrl, 'JPEG', 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }
      
      setProgress(100);
      setGenerationState('done');

      const filename = `${data.patient.name.replace(/ /g, '_') || 'Patient'}_${data.date.replace(/-/g, '')}_${data.id}.pdf`;
      pdf.save(filename);
      
      setTimeout(() => {
        setGenerationState('idle');
        setProgress(0);
        setIsGenerating(false);
        setView('edit');
      }, 3000);
      
    } catch (error: any) {
      console.error("PDF generation failed:", error);
      alert("Failed to generate PDF: " + (error?.message || error));
      setGenerationState('idle');
      setProgress(0);
      setIsGenerating(false);
      setView('edit');
    }
  };

  const fillSampleData = () => {
    if(window.confirm('This will overwrite current data. Proceed?')) {
      setData({
        ...initialPrescriptionData,
        patient: { ...initialPrescriptionData.patient, name: 'John Doe', age: '45', gender: 'Male', mobile: '9876543210', address: '123 Main St, Anytown', heightFeet: '5', heightInches: '10', weightKg: '75' },
        vitals: { bp: '120/80', pulse: '72', rr: '16', temp: '98.6', spo2: '98', rbs: '110', pain: '2', gcs: '15' },
        complaints: 'Patient complaining of mild chest pain and shortness of breath since 2 days.',
        history: { conditions: ['Hypertension', 'Diabetes'], additional: 'No known allergies' },
        examination: { general: 'Conscious, oriented', cvs: 'S1S2 normal', rs: 'Bilateral air entry clear', cns: 'NAD', abdomen: 'Soft, non-tender', local: '' },
        diagnosis: { primary: 'Viral Fever', secondary: 'Hypertension', differential: '' },
        medications: [
          { id: '1', name: 'Tab. Paracetamol', strength: '500mg', dose: '1 Tablet', frequency: 'SOS', route: 'Oral', timing: 'After Food', duration: '3 Days', instructions: 'For fever > 99 F' },
          { id: '2', name: 'Tab. Amlodipine', strength: '5mg', dose: '1 Tablet', frequency: 'OD', route: 'Oral', timing: 'Morning', duration: '30 Days', instructions: 'Continue regular BP meds' }
        ],
        advice: { text: 'Drink plenty of water. Monitor BP daily.', chips: ['Hydration', 'Rest'] }
      });
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 relative pb-24">
      {view === 'edit' ? (
        <EMRForm data={data} update={updateData} />
      ) : (
        <div className="py-8 overflow-auto flex justify-center bg-gray-200 min-h-screen">
          <div className="transform scale-[0.45] sm:scale-[0.6] md:scale-75 lg:scale-100 origin-top">
            <PDFPreview data={data} />
          </div>
        </div>
      )}

      {/* Sticky Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] p-4 flex justify-between items-center z-50">
        <div className="flex gap-4">
          <button onClick={() => {
            if(window.confirm('Clear all data and start new?')) {
              setData(initialPrescriptionData);
              localStorage.removeItem('xzecure_emr_draft');
            }
          }} className="text-red-500 hover:text-red-700 font-medium text-sm flex items-center gap-1">
            <FileClock className="w-4 h-4" /> Reset
          </button>
          
          <button onClick={fillSampleData} className="text-blue-500 hover:text-blue-700 font-medium text-sm flex items-center gap-1">
             Fill Sample Data
          </button>
        </div>
        
        <div className="flex gap-3 items-center">
          {generationState === 'generating' && (
            <div className="flex items-center gap-2 mr-2">
              <span className="text-sm font-medium text-gray-600 hidden sm:inline">Preparing PDF...</span>
              <div className="w-24 h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }}></div>
              </div>
            </div>
          )}
          
          {generationState === 'done' && (
            <div className="flex items-center gap-1 text-green-600 font-medium text-sm mr-2 animate-pulse">
              <CheckCircle className="w-5 h-5" /> Done
            </div>
          )}
          
          {view === 'preview' ? (
            <>
              <button onClick={() => setView('edit')} className="px-6 py-2 bg-gray-200 text-gray-800 font-semibold rounded-lg hover:bg-gray-300 transition-colors">
                Edit
              </button>
              <button onClick={() => window.print()} className="px-6 py-2 bg-blue-100 text-blue-800 font-semibold rounded-lg hover:bg-blue-200 transition-colors flex items-center gap-2">
                <Printer className="w-5 h-5" /> Print / Save
              </button>
            </>
          ) : (
            <button onClick={() => setView('preview')} className="px-6 py-2 bg-gray-200 text-gray-800 font-semibold rounded-lg hover:bg-gray-300 transition-colors">
              Preview
            </button>
          )}
          
          <button 
            onClick={generatePDF} 
            disabled={isGenerating || generationState === 'done'}
            className="px-6 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {isGenerating ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Download className="w-5 h-5" />}
            {isGenerating ? 'Generating...' : 'Generate PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}
