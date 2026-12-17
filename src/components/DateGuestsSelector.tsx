import React, { useState } from 'react';
import { parseDayStr } from '../utils/blockedNights';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';

interface DateGuestsSelectorProps {
  checkIn?: string;
  checkOut?: string;
  adults: number;
  children: number;
  babies: number;
  onDateGuestsChange: (dates: { checkIn?: string; checkOut?: string }, guests: { adults: number; children: number; babies: number }) => void;
  isDateUnavailable?: (date: Date) => boolean; // Fonction optionnelle pour vérifier si une date est indisponible
  isDateRangeUnavailable?: (startDate: Date, endDate: Date) => boolean; // Fonction optionnelle pour vérifier si une plage de dates chevauche une période indisponible
  /** Sans marges externes (dans une carte parente) */
  embedded?: boolean;
}

export const DateGuestsSelector: React.FC<DateGuestsSelectorProps> = ({
  checkIn,
  checkOut,
  adults,
  children,
  babies,
  onDateGuestsChange,
  isDateUnavailable,
  isDateRangeUnavailable,
  embedded = false,
}) => {
  const { t, language } = useLanguage();
  const dateLocale = language === 'en' ? 'en-US' : 'fr-FR';
  const dayNames = [
    t('calendar.daySun'),
    t('calendar.dayMon'),
    t('calendar.dayTue'),
    t('calendar.dayWed'),
    t('calendar.dayThu'),
    t('calendar.dayFri'),
    t('calendar.daySat'),
  ];
  const [showModal, setShowModal] = useState(false);
  const [tempCheckIn, setTempCheckIn] = useState(checkIn);
  const [tempCheckOut, setTempCheckOut] = useState(checkOut);
  const [tempAdults, setTempAdults] = useState(adults);
  const [tempChildren, setTempChildren] = useState(children);
  const [tempBabies, setTempBabies] = useState(babies);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarMode, setCalendarMode] = useState<'checkIn' | 'checkOut'>('checkIn');
  // Initialiser le mois avec la date de check-in si disponible, sinon la date actuelle
  const getInitialMonth = (): Date => {
    if (checkIn) {
      try {
        const checkInDate = new Date(checkIn);
        if (!isNaN(checkInDate.getTime())) {
          return new Date(checkInDate.getFullYear(), checkInDate.getMonth(), 1);
        }
      } catch {
        // Si erreur de parsing, utiliser la date actuelle
      }
    }
    return new Date();
  };
  const [currentMonth, setCurrentMonth] = useState(getInitialMonth());

  // Synchroniser les valeurs temporaires avec les props quand elles changent depuis l'extérieur
  // Utiliser un ref pour éviter les boucles infinies
  const prevPropsRef = React.useRef({ checkIn, checkOut, adults, children, babies });
  
  React.useEffect(() => {
    // Synchroniser seulement si les props ont changé depuis l'extérieur (pas depuis nos propres mises à jour)
    const propsChanged = 
      prevPropsRef.current.checkIn !== checkIn ||
      prevPropsRef.current.checkOut !== checkOut ||
      prevPropsRef.current.adults !== adults ||
      prevPropsRef.current.children !== children ||
      prevPropsRef.current.babies !== babies;
    
    if (propsChanged) {
      // Mettre à jour les valeurs temporaires seulement si les props ont changé depuis l'extérieur
      if (checkIn !== undefined && checkIn !== tempCheckIn) {
        setTempCheckIn(checkIn);
      }
      if (checkOut !== undefined && checkOut !== tempCheckOut) {
        setTempCheckOut(checkOut);
      }
      if (adults !== undefined && adults !== tempAdults) {
        setTempAdults(adults);
      }
      if (children !== undefined && children !== tempChildren) {
        setTempChildren(children);
      }
      if (babies !== undefined && babies !== tempBabies) {
        setTempBabies(babies);
      }
      
      // Mettre à jour le mois du calendrier si checkIn change
      if (checkIn && checkIn !== prevPropsRef.current.checkIn) {
        try {
          const checkInDate = new Date(checkIn);
          if (!isNaN(checkInDate.getTime())) {
            const checkInMonth = new Date(checkInDate.getFullYear(), checkInDate.getMonth(), 1);
            setCurrentMonth(checkInMonth);
          }
        } catch {
          // Ignorer les erreurs de parsing
        }
      }
      
      // Mettre à jour la référence
      prevPropsRef.current = { checkIn, checkOut, adults, children, babies };
    }
  }, [checkIn, checkOut, adults, children, babies, tempCheckIn, tempCheckOut, tempAdults, tempChildren, tempBabies]);

  const formatDate = (dateString?: string) => {
    if (!dateString || dateString === '') return t('calendar.choose');
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return t('calendar.choose');
      return date.toLocaleDateString(dateLocale, {
        day: 'numeric',
        month: 'short',
      });
    } catch {
      return t('calendar.choose');
    }
  };

  const getTotalGuests = () => {
    return tempAdults + tempChildren + tempBabies;
  };

  const getGuestsText = () => {
    const total = getTotalGuests();
    if (total === 0) {
      return t('calendar.choose');
    }
    return t(total === 1 ? 'calendar.guest_one' : 'calendar.guest_other', {
      count: String(total),
    });
  };

  const handleApply = () => {
    // Vérifier si la plage complète chevauche une période indisponible
    if (tempCheckIn && tempCheckOut && isDateRangeUnavailable) {
      const checkInDate = parseDayStr(tempCheckIn);
      const checkOutDate = parseDayStr(tempCheckOut);
      if (isDateRangeUnavailable(checkInDate, checkOutDate)) {
        // La plage chevauche une période indisponible, ne pas appliquer
        return;
      }
    }
    
    onDateGuestsChange(
      { checkIn: tempCheckIn, checkOut: tempCheckOut },
      { adults: tempAdults, children: tempChildren, babies: tempBabies }
    );
    setShowModal(false);
  };

  const handleReset = () => {
    setTempCheckIn(undefined);
    setTempCheckOut(undefined);
    setTempAdults(1);
    setTempChildren(0);
    setTempBabies(0);
  };

  const incrementGuests = (type: 'adults' | 'children' | 'babies') => {
    switch (type) {
      case 'adults':
        if (tempAdults < 16) setTempAdults(tempAdults + 1);
        break;
      case 'children':
        if (tempChildren < 10) setTempChildren(tempChildren + 1);
        break;
      case 'babies':
        if (tempBabies < 5) setTempBabies(tempBabies + 1);
        break;
    }
  };

  const decrementGuests = (type: 'adults' | 'children' | 'babies') => {
    switch (type) {
      case 'adults':
        if (tempAdults > 1) setTempAdults(tempAdults - 1);
        break;
      case 'children':
        if (tempChildren > 0) setTempChildren(tempChildren - 1);
        break;
      case 'babies':
        if (tempBabies > 0) setTempBabies(tempBabies - 1);
        break;
    }
  };

  const openCalendar = (mode: 'checkIn' | 'checkOut') => {
    // Réinitialiser les valeurs temporaires avec les props actuelles quand on ouvre le calendrier
    if (checkIn !== undefined) {
      setTempCheckIn(checkIn);
    }
    if (checkOut !== undefined) {
      setTempCheckOut(checkOut);
    }
    setCalendarMode(mode);
    setShowCalendar(true);
  };

  const openGuestsModal = () => {
    setShowModal(true);
  };

  // Fonctions pour le calendrier
  const getDaysInMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (date: Date) => {
    return new Date(date.getFullYear(), date.getMonth(), 1).getDay();
  };

  const getMonthName = (date: Date) => {
    return date.toLocaleDateString(dateLocale, { month: 'long', year: 'numeric' });
  };

  const isToday = (day: number) => {
    const today = new Date();
    const currentDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    return today.toDateString() === currentDate.toDateString();
  };

  const isPastDate = (day: number) => {
    const today = new Date();
    const currentDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    // Réinitialiser les heures pour comparer seulement les dates
    today.setHours(0, 0, 0, 0);
    currentDate.setHours(0, 0, 0, 0);
    return currentDate < today;
  };

  // Fonction helper pour normaliser une date au format YYYY-MM-DD (sans décalage de fuseau horaire)
  const formatDateToISO = (year: number, month: number, day: number): string => {
    const monthStr = String(month + 1).padStart(2, '0');
    const dayStr = String(day).padStart(2, '0');
    return `${year}-${monthStr}-${dayStr}`;
  };

  const isSelected = (day: number) => {
    const dateStr = formatDateToISO(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    return dateStr === tempCheckIn || dateStr === tempCheckOut;
  };

  const isInRange = (day: number) => {
    if (!tempCheckIn || !tempCheckOut) return false;
    const dateStr = formatDateToISO(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    return dateStr > tempCheckIn && dateStr < tempCheckOut;
  };

  const handleDateSelect = (day: number) => {
    // Empêcher la sélection de dates passées
    if (isPastDate(day)) {
      return;
    }

    // Normaliser la date en utilisant les composants locaux pour éviter le décalage de fuseau horaire
    const dateObj = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dayStr = String(dateObj.getDate()).padStart(2, '0');
    const selectedDate = `${year}-${month}-${dayStr}`;
    
    if (calendarMode === 'checkIn') {
      // Pour le check-in, vérifier que la date n'est pas indisponible
      if (isDateUnavailable && isDateUnavailable(dateObj)) {
        return;
      }
      
      const newCheckIn = selectedDate;
      setTempCheckIn(newCheckIn);
      // Si la date de départ est antérieure à la date d'arrivée, la réinitialiser
      if (tempCheckOut && newCheckIn >= tempCheckOut) {
        setTempCheckOut(undefined);
      }
      // Passer automatiquement à la sélection de la date de départ
      setCalendarMode('checkOut');
      // Ne pas fermer le calendrier, continuer avec la sélection de checkOut
    } else {
      // Pour le check-out, vérifier d'abord si on a un check-in
      const finalCheckIn = tempCheckIn;
      const newCheckOut = selectedDate;
      
      // Vérifier que la date de fin est supérieure ou égale à la date de début
      // Permettre l'égalité pour les locations d'un jour (ex: du 1er au 1er janvier)
      if (finalCheckIn && newCheckOut < finalCheckIn) {
        // La date de fin ne peut pas être avant la date de début
        return;
      }
      
      // Pour le check-out, on ne bloque pas les dates individuelles indisponibles
      // car on vérifie la plage complète avec isDateRangeUnavailable
      // Cela permet de sélectionner une date de fin qui est dans une période indisponible
      // si la plage complète ne chevauche pas une période indisponible
      
      setTempCheckOut(newCheckOut);
      // Fermer le calendrier après avoir sélectionné checkOut
      setShowCalendar(false);
      
      // Sauvegarder automatiquement quand les deux dates sont sélectionnées
      if (finalCheckIn && newCheckOut) {
        // Vérifier si la plage complète chevauche une période indisponible
        if (isDateRangeUnavailable) {
          const checkInDate = parseDayStr(finalCheckIn);
          const checkOutDate = parseDayStr(newCheckOut);
          if (isDateRangeUnavailable(checkInDate, checkOutDate)) {
            // La plage chevauche une période indisponible, ne pas sauvegarder
            setTempCheckOut(undefined);
            return;
          }
        }
        
        // Utiliser setTimeout pour s'assurer que setTempCheckOut est terminé
        setTimeout(() => {
          onDateGuestsChange(
            { checkIn: finalCheckIn, checkOut: newCheckOut },
            { adults: tempAdults, children: tempChildren, babies: tempBabies }
          );
        }, 0);
      }
    }
  };

  const navigateMonth = (direction: 'prev' | 'next') => {
    const newMonth = new Date(currentMonth);
    if (direction === 'prev') {
      newMonth.setMonth(newMonth.getMonth() - 1);
    } else {
      newMonth.setMonth(newMonth.getMonth() + 1);
    }
    setCurrentMonth(newMonth);
  };

  const renderCalendar = () => {
    const daysInMonth = getDaysInMonth(currentMonth);
    const firstDay = getFirstDayOfMonth(currentMonth);
    const days = [];

    // Jours du mois précédent (pour remplir la première semaine)
    for (let i = 0; i < firstDay; i++) {
      days.push(
        <View key={`empty-${i}`} style={styles.calendarDay} />
      );
    }

    // Jours du mois actuel
    for (let day = 1; day <= daysInMonth; day++) {
      const isSelectedDay = isSelected(day);
      const isTodayDay = isToday(day);
      const isInRangeDay = isInRange(day);
      const isPastDay = isPastDate(day);
      const currentDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
      const isUnavailableDay = isDateUnavailable ? isDateUnavailable(currentDate) : false;
      // Une case grisée = nuit prise. On peut quand même y partir (jour de départ) :
      // la plage complète est vérifiée par isDateRangeUnavailable.
      const isDisabled = isPastDay || (isUnavailableDay && calendarMode === 'checkIn');
      
      days.push(
        <TouchableOpacity
          key={day}
          style={[
            styles.calendarDay,
            isTodayDay && styles.todayDay,
            isSelectedDay && styles.selectedDay,
            isInRangeDay && styles.rangeDay,
            isPastDay && styles.pastDay,
            isUnavailableDay && styles.unavailableDay,
          ]}
          onPress={() => handleDateSelect(day)}
          disabled={isDisabled}
        >
          <Text style={[
            styles.dayText,
            isTodayDay && styles.todayText,
            isSelectedDay && styles.selectedText,
            isInRangeDay && styles.rangeText,
            isPastDay && styles.pastText,
            isUnavailableDay && styles.unavailableText,
          ]}>
            {day}
          </Text>
        </TouchableOpacity>
      );
    }

    return days;
  };

  return (
    <>
      <View style={[styles.container, embedded && styles.containerEmbedded]}>
        {/* Arrivée */}
        <TouchableOpacity
          style={styles.item}
          onPress={() => openCalendar('checkIn')}
        >
          <Text style={styles.label}>{t('booking.arrival')}</Text>
          <Text style={styles.value}>{formatDate(tempCheckIn || checkIn)}</Text>
        </TouchableOpacity>

        {/* Séparateur */}
        <View style={styles.separator} />

        {/* Départ */}
        <TouchableOpacity
          style={styles.item}
          onPress={() => openCalendar('checkOut')}
        >
          <Text style={styles.label}>{t('booking.departure')}</Text>
          <Text style={styles.value}>{formatDate(tempCheckOut || checkOut)}</Text>
        </TouchableOpacity>

        {/* Séparateur */}
        <View style={styles.separator} />

        {/* Voyageurs */}
        <TouchableOpacity
          style={styles.item}
          onPress={openGuestsModal}
        >
          <Text style={styles.label}>{t('booking.guests')}</Text>
          <Text style={styles.value}>{getGuestsText()}</Text>
        </TouchableOpacity>
      </View>

      {/* Modal du calendrier */}
      <Modal
        visible={showCalendar}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        onRequestClose={() => setShowCalendar(false)}
      >
        <View style={styles.calendarModalContainer}>
          <View style={styles.calendarHeader}>
            <TouchableOpacity onPress={() => setShowCalendar(false)}>
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
            <Text style={styles.calendarTitle}>
              {calendarMode === 'checkIn' ? t('calendar.arrivalDate') : t('calendar.departureDate')}
            </Text>
            <View style={{ width: 24 }} />
          </View>
          
          <View style={styles.calendarContainer}>
            {/* Navigation du mois */}
            <View style={styles.monthNavigation}>
              <TouchableOpacity onPress={() => navigateMonth('prev')}>
                <Ionicons name="chevron-back" size={24} color="#2E7D32" />
              </TouchableOpacity>
              <Text style={styles.monthTitle}>{getMonthName(currentMonth)}</Text>
              <TouchableOpacity onPress={() => navigateMonth('next')}>
                <Ionicons name="chevron-forward" size={24} color="#2E7D32" />
              </TouchableOpacity>
            </View>

            {/* Jours de la semaine */}
            <View style={styles.weekDays}>
              {dayNames.map(day => (
                <Text key={day} style={styles.weekDayText}>{day}</Text>
              ))}
            </View>

            {/* Calendrier */}
            <View style={styles.calendar}>
              {renderCalendar()}
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal pour les voyageurs */}
      <Modal
        visible={showModal}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        onRequestClose={() => setShowModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={handleReset}>
              <Text style={styles.resetText}>{t('common.reset')}</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{t('calendar.guestsCountTitle')}</Text>
            <TouchableOpacity onPress={handleApply}>
              <Text style={styles.applyText}>{t('calendar.validate')}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent}>
            {/* Adultes */}
            <View style={styles.guestCard}>
              <View style={styles.guestInfo}>
                <Ionicons name="person" size={20} color="#2E7D32" />
                <View style={styles.guestDetails}>
                  <Text style={styles.guestLabel}>{t('calendar.adults')}</Text>
                  <Text style={styles.guestSubLabel}>{t('calendar.adultsHint')}</Text>
                </View>
              </View>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={[styles.guestButton, tempAdults <= 1 && styles.guestButtonDisabled]}
                  onPress={() => decrementGuests('adults')}
                  disabled={tempAdults <= 1}
                >
                  <Ionicons name="remove" size={18} color={tempAdults <= 1 ? '#ccc' : '#333'} />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{tempAdults}</Text>
                <TouchableOpacity
                  style={[styles.guestButton, tempAdults >= 16 && styles.guestButtonDisabled]}
                  onPress={() => incrementGuests('adults')}
                  disabled={tempAdults >= 16}
                >
                  <Ionicons name="add" size={18} color={tempAdults >= 16 ? '#ccc' : '#333'} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Enfants */}
            <View style={styles.guestCard}>
              <View style={styles.guestInfo}>
                <Ionicons name="person-outline" size={20} color="#2E7D32" />
                <View style={styles.guestDetails}>
                  <Text style={styles.guestLabel}>{t('calendar.children')}</Text>
                  <Text style={styles.guestSubLabel}>{t('calendar.childrenHint')}</Text>
                </View>
              </View>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={[styles.guestButton, tempChildren <= 0 && styles.guestButtonDisabled]}
                  onPress={() => decrementGuests('children')}
                  disabled={tempChildren <= 0}
                >
                  <Ionicons name="remove" size={18} color={tempChildren <= 0 ? '#ccc' : '#333'} />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{tempChildren}</Text>
                <TouchableOpacity
                  style={[styles.guestButton, tempChildren >= 10 && styles.guestButtonDisabled]}
                  onPress={() => incrementGuests('children')}
                  disabled={tempChildren >= 10}
                >
                  <Ionicons name="add" size={18} color={tempChildren >= 10 ? '#ccc' : '#333'} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Bébés */}
            <View style={styles.guestCard}>
              <View style={styles.guestInfo}>
                <Ionicons name="baby" size={20} color="#2E7D32" />
                <View style={styles.guestDetails}>
                  <Text style={styles.guestLabel}>{t('calendar.infants')}</Text>
                  <Text style={styles.guestSubLabel}>{t('calendar.infantsHint')}</Text>
                </View>
              </View>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={[styles.guestButton, tempBabies <= 0 && styles.guestButtonDisabled]}
                  onPress={() => decrementGuests('babies')}
                  disabled={tempBabies <= 0}
                >
                  <Ionicons name="remove" size={18} color={tempBabies <= 0 ? '#ccc' : '#333'} />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{tempBabies}</Text>
                <TouchableOpacity
                  style={[styles.guestButton, tempBabies >= 5 && styles.guestButtonDisabled]}
                  onPress={() => incrementGuests('babies')}
                  disabled={tempBabies >= 5}
                >
                  <Ionicons name="add" size={18} color={tempBabies >= 5 ? '#ccc' : '#333'} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.totalCard}>
              <Ionicons name="people-circle" size={24} color="#2E7D32" />
              <Text style={styles.totalText}>
                {t('calendar.totalGuests', {
                  count: t(
                    getTotalGuests() === 1 ? 'calendar.guest_one' : 'calendar.guest_other',
                    { count: String(getTotalGuests()) }
                  ),
                })}
              </Text>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fff',
    marginHorizontal: 20,
    marginVertical: 10,
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
  },
  containerEmbedded: {
    marginHorizontal: 0,
    marginVertical: 0,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    shadowOpacity: 0.06,
    elevation: 2,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
  },
  label: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    fontWeight: '500',
  },
  value: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  separator: {
    width: 1,
    height: 40,
    backgroundColor: '#e0e0e0',
    marginHorizontal: 8,
  },
  calendarModalContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  calendarTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  calendarContainer: {
    flex: 1,
    padding: 20,
  },
  monthNavigation: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  monthTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  weekDays: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  weekDayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
    paddingVertical: 10,
  },
  calendar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDay: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 5,
  },
  todayDay: {
    backgroundColor: '#e8f5e8',
    borderRadius: 20,
  },
  selectedDay: {
    backgroundColor: '#2E7D32',
    borderRadius: 20,
  },
  rangeDay: {
    backgroundColor: '#f0f8f0',
  },
  dayText: {
    fontSize: 16,
    color: '#333',
  },
  todayText: {
    color: '#2E7D32',
    fontWeight: 'bold',
  },
  selectedText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  rangeText: {
    color: '#2E7D32',
  },
  pastDay: {
    backgroundColor: '#f5f5f5',
  },
  pastText: {
    color: '#ccc',
  },
  unavailableDay: {
    backgroundColor: '#ffe0e0',
    opacity: 0.6,
  },
  unavailableText: {
    color: '#999',
    textDecorationLine: 'line-through',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    backgroundColor: '#fff',
  },
  resetText: {
    fontSize: 16,
    color: '#dc3545',
    fontWeight: '500',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  applyText: {
    fontSize: 16,
    color: '#2E7D32',
    fontWeight: 'bold',
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  guestCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    marginBottom: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  guestInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  guestDetails: {
    marginLeft: 15,
  },
  guestLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  guestSubLabel: {
    fontSize: 13,
    color: '#666',
    marginTop: 2,
  },
  guestControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  guestButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  guestButtonDisabled: {
    backgroundColor: '#f8f8f8',
  },
  guestCount: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginHorizontal: 20,
    minWidth: 30,
    textAlign: 'center',
  },
  totalCard: {
    backgroundColor: '#f0f8f0',
    borderRadius: 12,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  totalText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
    marginLeft: 10,
  },
});

export default DateGuestsSelector;